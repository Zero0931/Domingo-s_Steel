import { useMemo, useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Download, Pencil, Plus, Upload } from 'lucide-react';
import { z } from 'zod';
import { db, isDemo } from '@/lib/supabase';
import { qk, useBranches, useLocations, useProducts, useProfiles } from '@/lib/queries';
import { useAuth } from '@/lib/auth';
import { CATEGORIES, CATEGORY_LABEL, peso, UNIT_LABEL } from '@/lib/format';
import { downloadCsv, parseCsvObjects, toCsv } from '@/lib/csv';
import { useToast } from '@/components/Toast';
import { CategoryBadge, Field, Modal, PageHeader, QueryState, Tabs } from '@/components/ui';
import type { AppRole, Branch, Category, Location, LocationType, Product, Unit } from '@/types/db';

type Tab = 'products' | 'locations' | 'users';
const UNITS = Object.keys(UNIT_LABEL) as Unit[];

export default function SettingsPage() {
  const [tab, setTab] = useState<Tab>('products');
  return (
    <div>
      <PageHeader title="Settings" />
      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        options={[
          { value: 'products', label: 'Products' },
          { value: 'locations', label: 'Locations' },
          { value: 'users', label: 'Users' },
        ]}
      />
      {tab === 'products' && <ProductsTab />}
      {tab === 'locations' && <LocationsTab />}
      {tab === 'users' && <UsersTab />}
    </div>
  );
}

// ── Products ─────────────────────────────────────────────────────────
const optNum = z
  .string()
  .trim()
  .transform((v) => (v === '' ? null : Number(v)))
  .refine((v) => v === null || (Number.isFinite(v) && v > 0), 'Must be more than 0');

const productSchema = z.object({
  sku: z.string().trim().min(1, 'Required').max(40),
  name: z.string().trim().min(1, 'Required').max(120),
  category: z.enum(['pvc', 'roll', 'roofing']),
  subtype: z.string().trim().max(60).transform((v) => v || null),
  finish: z.string().trim().max(60).transform((v) => v || null),
  length_cm: optNum,
  width_cm: optNum,
  thickness_mm: optNum,
  gauge: z.string().trim().max(20).transform((v) => v || null),
  unit: z.enum(UNITS as [Unit, ...Unit[]]),
  price: z.string().trim().transform(Number).refine((v) => Number.isFinite(v) && v >= 0, 'Invalid price'),
  reorder_level: z
    .string()
    .trim()
    .transform((v) => (v === '' ? 0 : Number(v)))
    .refine((v) => Number.isFinite(v) && v >= 0, 'Invalid'),
  is_active: z.boolean(),
});
type ProductForm = z.input<typeof productSchema>;

const toForm = (p?: Product): ProductForm => ({
  sku: p?.sku ?? '',
  name: p?.name ?? '',
  category: p?.category ?? 'pvc',
  subtype: p?.subtype ?? '',
  finish: p?.finish ?? '',
  length_cm: p?.length_cm?.toString() ?? '',
  width_cm: p?.width_cm?.toString() ?? '',
  thickness_mm: p?.thickness_mm?.toString() ?? '',
  gauge: p?.gauge ?? '',
  unit: p?.unit ?? 'pc',
  price: p?.price?.toString() ?? '',
  reorder_level: p?.reorder_level?.toString() ?? '',
  is_active: p?.is_active ?? true,
});

const CSV_HEADERS = ['sku', 'name', 'category', 'subtype', 'finish', 'length_cm', 'width_cm', 'thickness_mm', 'gauge', 'unit', 'price', 'reorder_level'];

function ProductsTab() {
  const products = useProducts();
  const qc = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = useState<Product | 'new' | null>(null);
  const [cat, setCat] = useState<Category | ''>('');
  const [importing, setImporting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const list = useMemo(() => (products.data ?? []).filter((p) => !cat || p.category === cat), [products.data, cat]);

  const importCsv = async (file: File) => {
    setImporting(true);
    try {
      if (file.size > 2_000_000) throw new Error('File too large (max 2 MB)');
      const rows = parseCsvObjects(await file.text());
      if (!rows.length) throw new Error('CSV is empty');
      const parsed = rows.map((r, i) => {
        const res = productSchema.safeParse({
          ...toForm(),
          ...Object.fromEntries(CSV_HEADERS.map((h) => [h, r[h] ?? ''])),
          category: (r.category || '').toLowerCase(),
          unit: (r.unit || 'pc').toLowerCase(),
          is_active: true,
        });
        if (!res.success) throw new Error(`Row ${i + 2}: ${res.error.issues[0].path[0]} — ${res.error.issues[0].message}`);
        return { ...res.data, is_sample: false };
      });
      const dup = parsed.find((p, i) => parsed.findIndex((q) => q.sku === p.sku) !== i);
      if (dup) throw new Error(`Duplicate SKU in file: ${dup.sku}`);
      for (let i = 0; i < parsed.length; i += 500) {
        const { error } = await db().from('products').upsert(parsed.slice(i, i + 500), { onConflict: 'sku' });
        if (error) throw error;
      }
      toast.success(`Imported ${parsed.length} products`);
      void qc.invalidateQueries({ queryKey: qk.products });
    } catch (e) {
      toast.error(e instanceof Error && !('code' in e) ? e.message : e);
    } finally {
      setImporting(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center">
        <select className="input mb-2 mr-2 w-auto" value={cat} onChange={(e) => setCat(e.target.value as Category | '')} aria-label="Category">
          <option value="">All</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABEL[c]}
            </option>
          ))}
        </select>
        <button className="btn-primary btn-sm mb-2 mr-2" onClick={() => setEditing('new')}>
          <Plus className="h-4 w-4" aria-hidden />
          <span>Add</span>
        </button>
        <button className="btn-secondary btn-sm mb-2 mr-2" onClick={() => fileRef.current?.click()} disabled={importing}>
          <Upload className="h-4 w-4" aria-hidden />
          <span>{importing ? 'Importing…' : 'Import CSV'}</span>
        </button>
        <button
          className="btn-ghost btn-sm mb-2"
          onClick={() => downloadCsv('products-template.csv', toCsv(CSV_HEADERS, [['40-PT001', 'PVC Partition 40-PT001', 'pvc', 'Partition', 'Light wood', 290, 40, '', '', 'pc', 770, 20]]))}
        >
          <Download className="h-4 w-4" aria-hidden />
          <span>Template</span>
        </button>
        <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => e.target.files?.[0] && void importCsv(e.target.files[0])} />
      </div>

      <QueryState q={{ ...products, data: products.data ? list : undefined }} empty={{ when: (d) => d.length === 0, title: 'No products' }}>
        {(rows) => (
          <ul className="card divide-y divide-steel-100">
            {rows.map((p) => (
              <li key={p.id} className="flex items-center px-3 py-2 sm:px-4">
                <span className="min-w-0 flex-1">
                  <span className="flex items-center">
                    <span className="mr-2 min-w-0 truncate text-sm font-semibold">{p.name}</span>
                    {!p.is_active && <span className="chip bg-steel-100 text-steel-600">Inactive</span>}
                    {p.is_sample && <span className="chip ml-1 bg-accent-300 text-steel-900">Sample</span>}
                  </span>
                  <span className="block truncate text-xs text-steel-500">
                    {p.sku} · {peso(p.price)} / {UNIT_LABEL[p.unit]}
                  </span>
                </span>
                <CategoryBadge c={p.category} />
                <button className="ml-2 flex h-10 w-10 flex-none items-center justify-center rounded-lg hover:bg-steel-100" onClick={() => setEditing(p)} aria-label={`Edit ${p.name}`}>
                  <Pencil className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </QueryState>

      {editing && <ProductModal product={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function ProductModal({ product, onClose }: { product?: Product; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState<ProductForm>(() => toForm(product));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof ProductForm>(k: K, v: ProductForm[K]) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const res = productSchema.safeParse(form);
    if (!res.success) {
      setErrors(Object.fromEntries(res.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const q = product ? db().from('products').update(res.data).eq('id', product.id) : db().from('products').insert(res.data);
      const { error } = await q;
      if (error) throw error;
      toast.success(product ? 'Saved' : 'Product added');
      void qc.invalidateQueries({ queryKey: qk.products });
      onClose();
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(false);
    }
  };

  const text = (k: keyof ProductForm, label: string, opts: { numeric?: boolean; max?: number } = {}) => (
    <Field label={label} error={errors[k]}>
      {(id) => (
        <input
          id={id}
          className="input"
          inputMode={opts.numeric ? 'decimal' : undefined}
          value={String(form[k] ?? '')}
          maxLength={opts.max ?? 120}
          aria-invalid={!!errors[k]}
          onChange={(e) => set(k, (opts.numeric ? e.target.value.replace(/[^0-9.]/g, '') : e.target.value) as never)}
        />
      )}
    </Field>
  );

  return (
    <Modal
      open
      onClose={() => !busy && onClose()}
      title={product ? 'Edit product' : 'New product'}
      footer={
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" form="product-form" className="btn-primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      }
    >
      <form id="product-form" onSubmit={submit} className="grid grid-cols-2 gap-3" noValidate>
        <div className="col-span-2">{text('name', 'Name')}</div>
        {text('sku', 'SKU', { max: 40 })}
        <Field label="Category">
          {(id) => (
            <select id={id} className="input" value={form.category} onChange={(e) => set('category', e.target.value as Category)}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABEL[c]}
                </option>
              ))}
            </select>
          )}
        </Field>
        {text('subtype', 'Type', { max: 60 })}
        {text('finish', 'Color / design', { max: 60 })}
        {text('length_cm', 'Length (cm)', { numeric: true })}
        {text('width_cm', 'Width (cm)', { numeric: true })}
        {text('thickness_mm', 'Thickness (mm)', { numeric: true })}
        {text('gauge', 'Gauge', { max: 20 })}
        <Field label="Unit">
          {(id) => (
            <select id={id} className="input" value={form.unit} onChange={(e) => set('unit', e.target.value as Unit)}>
              {UNITS.map((u) => (
                <option key={u} value={u}>
                  {UNIT_LABEL[u]}
                </option>
              ))}
            </select>
          )}
        </Field>
        {text('price', 'Price (₱)', { numeric: true })}
        {text('reorder_level', 'Reorder at', { numeric: true })}
        <label className="col-span-2 flex min-h-[44px] items-center">
          <input type="checkbox" className="h-5 w-5 accent-brand-700" checked={form.is_active} onChange={(e) => set('is_active', e.target.checked)} />
          <span className="ml-2 text-sm font-semibold">Active</span>
        </label>
      </form>
    </Modal>
  );
}

// ── Locations & branches ─────────────────────────────────────────────
function LocationsTab() {
  const branches = useBranches();
  const locations = useLocations();
  const [editLoc, setEditLoc] = useState<Location | 'new' | null>(null);
  const [editBranch, setEditBranch] = useState<Branch | 'new' | null>(null);

  return (
    <div>
      <div className="mb-3 flex flex-wrap">
        <button className="btn-primary btn-sm mb-2 mr-2" onClick={() => setEditLoc('new')} disabled={!branches.data?.length}>
          <Plus className="h-4 w-4" aria-hidden />
          <span>Location</span>
        </button>
        <button className="btn-secondary btn-sm mb-2" onClick={() => setEditBranch('new')}>
          <Plus className="h-4 w-4" aria-hidden />
          <span>Branch</span>
        </button>
      </div>
      <QueryState q={branches} empty={{ when: (d) => d.length === 0, title: 'No branches' }}>
        {(bs) => (
          <div className="space-y-3">
            {bs.map((b) => (
              <section key={b.id} className="card">
                <div className="flex items-center border-b border-steel-100 px-4 py-2">
                  <span className="min-w-0 flex-1 truncate font-bold">
                    {b.name} <span className="font-mono text-xs font-normal text-steel-500">{b.code}</span>
                  </span>
                  {!b.is_active && <span className="chip mr-1 bg-steel-100 text-steel-600">Inactive</span>}
                  <button className="flex h-10 w-10 items-center justify-center rounded-lg hover:bg-steel-100" onClick={() => setEditBranch(b)} aria-label={`Edit ${b.name}`}>
                    <Pencil className="h-4 w-4" />
                  </button>
                </div>
                <ul className="divide-y divide-steel-100">
                  {(locations.data ?? [])
                    .filter((l) => l.branch_id === b.id)
                    .map((l) => (
                      <li key={l.id} className="flex items-center px-4 py-2">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold">{l.name}</span>
                          <span className="block truncate text-xs capitalize text-steel-500">
                            {l.type} · {l.code}
                            {!l.is_active && ' · inactive'}
                          </span>
                        </span>
                        <button className="flex h-10 w-10 items-center justify-center rounded-lg hover:bg-steel-100" onClick={() => setEditLoc(l)} aria-label={`Edit ${l.name}`}>
                          <Pencil className="h-4 w-4" />
                        </button>
                      </li>
                    ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </QueryState>
      {editLoc && <LocationModal loc={editLoc === 'new' ? undefined : editLoc} branches={branches.data ?? []} onClose={() => setEditLoc(null)} />}
      {editBranch && <BranchModal branch={editBranch === 'new' ? undefined : editBranch} onClose={() => setEditBranch(null)} />}
    </div>
  );
}

const codeRule = z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,24}$/, '2–24 letters, numbers or -');

function LocationModal({ loc, branches, onClose }: { loc?: Location; branches: Branch[]; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({ name: loc?.name ?? '', code: loc?.code ?? '', type: (loc?.type ?? 'warehouse') as LocationType, branch_id: loc?.branch_id ?? branches[0]?.id ?? '', is_active: loc?.is_active ?? true });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const res = z.object({ name: z.string().trim().min(1, 'Required').max(80), code: codeRule, type: z.enum(['store', 'warehouse', 'yard']), branch_id: z.string().min(1, 'Required'), is_active: z.boolean() }).safeParse(f);
    if (!res.success) return setErrors(Object.fromEntries(res.error.issues.map((i) => [String(i.path[0]), i.message])));
    setErrors({});
    setBusy(true);
    const { error } = loc ? await db().from('locations').update(res.data).eq('id', loc.id) : await db().from('locations').insert(res.data);
    setBusy(false);
    if (error) return toast.error(error);
    toast.success('Saved');
    void qc.invalidateQueries({ queryKey: qk.locations });
    onClose();
  };

  return (
    <Modal open onClose={() => !busy && onClose()} title={loc ? 'Edit location' : 'New location'} footer={<SaveBar busy={busy} onCancel={onClose} onSave={() => void save()} />}>
      <div className="space-y-3">
        <Field label="Name" error={errors.name}>{(id) => <input id={id} className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={80} />}</Field>
        <Field label="Code" error={errors.code}>{(id) => <input id={id} className="input uppercase" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} maxLength={24} placeholder="MAIN-WH-C" />}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Type">
            {(id) => (
              <select id={id} className="input" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as LocationType })}>
                <option value="store">Store</option>
                <option value="warehouse">Warehouse</option>
                <option value="yard">Yard</option>
              </select>
            )}
          </Field>
          <Field label="Branch" error={errors.branch_id}>
            {(id) => (
              <select id={id} className="input" value={f.branch_id} onChange={(e) => setF({ ...f, branch_id: e.target.value })}>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
        <label className="flex min-h-[44px] items-center">
          <input type="checkbox" className="h-5 w-5 accent-brand-700" checked={f.is_active} onChange={(e) => setF({ ...f, is_active: e.target.checked })} />
          <span className="ml-2 text-sm font-semibold">Active</span>
        </label>
      </div>
    </Modal>
  );
}

function BranchModal({ branch, onClose }: { branch?: Branch; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({ name: branch?.name ?? '', code: branch?.code ?? '', address: branch?.address ?? '', is_active: branch?.is_active ?? true });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const res = z.object({ name: z.string().trim().min(1, 'Required').max(80), code: codeRule.refine((v) => v.length <= 20, 'Max 20'), address: z.string().trim().max(300).transform((v) => v || null), is_active: z.boolean() }).safeParse(f);
    if (!res.success) return setErrors(Object.fromEntries(res.error.issues.map((i) => [String(i.path[0]), i.message])));
    setErrors({});
    setBusy(true);
    const { error } = branch ? await db().from('branches').update(res.data).eq('id', branch.id) : await db().from('branches').insert(res.data);
    setBusy(false);
    if (error) return toast.error(error);
    toast.success('Saved');
    void qc.invalidateQueries({ queryKey: qk.branches });
    onClose();
  };

  return (
    <Modal open onClose={() => !busy && onClose()} title={branch ? 'Edit branch' : 'New branch'} footer={<SaveBar busy={busy} onCancel={onClose} onSave={() => void save()} />}>
      <div className="space-y-3">
        <Field label="Name" error={errors.name}>{(id) => <input id={id} className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={80} />}</Field>
        <Field label="Code" error={errors.code}>{(id) => <input id={id} className="input uppercase" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} maxLength={20} placeholder="BR3" />}</Field>
        <Field label="Address">{(id) => <input id={id} className="input" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} maxLength={300} />}</Field>
        <label className="flex min-h-[44px] items-center">
          <input type="checkbox" className="h-5 w-5 accent-brand-700" checked={f.is_active} onChange={(e) => setF({ ...f, is_active: e.target.checked })} />
          <span className="ml-2 text-sm font-semibold">Active</span>
        </label>
      </div>
    </Modal>
  );
}

function SaveBar({ busy, onCancel, onSave }: { busy: boolean; onCancel: () => void; onSave: () => void }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <button className="btn-secondary" onClick={onCancel} disabled={busy}>
        Cancel
      </button>
      <button className="btn-primary" onClick={onSave} disabled={busy}>
        {busy ? 'Saving…' : 'Save'}
      </button>
    </div>
  );
}

// ── Users ────────────────────────────────────────────────────────────
function UsersTab() {
  const profiles = useProfiles();
  const branches = useBranches();
  const { profile: me } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const [saving, setSaving] = useState<string | null>(null);

  const update = async (id: string, patch: { role?: AppRole; branch_id?: string | null }) => {
    setSaving(id);
    const { error } = await db().from('profiles').update(patch).eq('id', id);
    setSaving(null);
    if (error) return toast.error(error);
    toast.success('Saved');
    void qc.invalidateQueries({ queryKey: qk.profiles });
  };

  return (
    <div>
      {!isDemo && <p className="mb-3 text-sm text-steel-500">New logins: Supabase → Authentication → Add user. They appear here as Viewer.</p>}
      <QueryState q={profiles} empty={{ when: (d) => d.length === 0, title: 'No users' }}>
        {(list) => (
          <ul className="card divide-y divide-steel-100">
            {list.map((p) => (
              <li key={p.id} className={`grid grid-cols-1 gap-2 px-4 py-3 sm:grid-cols-3 sm:items-center ${saving === p.id ? 'opacity-60' : ''}`}>
                <span className="min-w-0 truncate font-semibold">
                  {p.full_name || '—'}
                  {p.id === me?.id && <span className="ml-1 text-xs font-normal text-steel-500">(you)</span>}
                </span>
                <select className="input" value={p.role} disabled={saving === p.id} onChange={(e) => void update(p.id, { role: e.target.value as AppRole })} aria-label="Role">
                  <option value="owner">Owner</option>
                  <option value="staff">Staff</option>
                  <option value="viewer">Viewer</option>
                </select>
                <select className="input" value={p.branch_id ?? ''} disabled={saving === p.id} onChange={(e) => void update(p.id, { branch_id: e.target.value || null })} aria-label="Branch">
                  <option value="">No branch</option>
                  {(branches.data ?? []).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </li>
            ))}
          </ul>
        )}
      </QueryState>
    </div>
  );
}
