import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useOrder, useProfiles, useRpc } from '@/lib/queries';
import { useAuth } from '@/lib/auth';
import { useScope } from '@/lib/scope';
import { docNo, fmtDate, fmtDateTime, NEXT_ORDER_STATUS, ORDER_STATUS_LABEL, peso, qty } from '@/lib/format';
import { useToast } from '@/components/Toast';
import { EmptyState, ErrorState, ListSkeleton, Modal, OrderBadge, PageHeader } from '@/components/ui';
import type { OrderStatus } from '@/types/db';

const ACTION_LABEL: Record<OrderStatus, string> = {
  pending: 'Pending',
  confirmed: 'Confirm & reserve',
  preparing: 'Start preparing',
  ready: 'Mark ready',
  released: 'Release (stock out)',
  cancelled: 'Cancel order',
};

export default function OrderPage() {
  const { id = '' } = useParams();
  const { canWrite } = useAuth();
  const scope = useScope();
  const q = useOrder(id);
  const profiles = useProfiles();
  const toast = useToast();
  const rpc = useRpc<{ p_order_id: string; p_status: OrderStatus; p_note: string | null }>('set_order_status');
  const [confirm, setConfirm] = useState<OrderStatus | null>(null);
  const [note, setNote] = useState('');

  if (q.error && !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!q.data) return <ListSkeleton />;
  const { order, history } = q.data;
  if (!order) return <EmptyState title="Order not found" action={<Link to="/orders" className="btn-secondary">Back</Link>} />;

  const who = (uid: string | null) => profiles.data?.find((p) => p.id === uid)?.full_name || '—';
  const next = NEXT_ORDER_STATUS[order.status];
  const canAct = canWrite && scope.writableLocations.some((l) => l.id === order.location_id);

  const run = (status: OrderStatus) => {
    rpc.mutate(
      { p_order_id: order.id, p_status: status, p_note: note.trim() || null },
      {
        onSuccess: () => {
          toast.success(`${docNo('SO', order.order_no)} → ${ORDER_STATUS_LABEL[status]}`);
          setConfirm(null);
          setNote('');
        },
        onError: (e) => toast.error(e),
      },
    );
  };

  return (
    <div>
      <PageHeader title={order.customer_name} back="/orders" sub={`${docNo('SO', order.order_no)} · ${fmtDateTime(order.created_at)}`} />

      <div className="grid gap-3 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          <section className="card p-4">
            <div className="mb-3 flex flex-wrap items-center">
              <OrderBadge s={order.status} />
              {order.stock_reserved && <span className="chip ml-1 bg-blue-50 text-blue-800">Stock reserved</span>}
            </div>
            <ul className="divide-y divide-steel-100">
              {(order.items ?? []).map((i) => (
                <li key={i.id} className="flex items-center py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{i.product?.name}</span>
                    <span className="block truncate text-xs text-steel-500">
                      {qty(i.qty, i.product?.unit)} × {peso(i.unit_price)}
                    </span>
                  </span>
                  <span className="ml-2 flex-none font-semibold">{peso(i.qty * i.unit_price)}</span>
                </li>
              ))}
            </ul>
            <div className="mt-2 flex items-center justify-between border-t border-steel-200 pt-2">
              <span className="font-semibold">Total</span>
              <span className="text-lg font-extrabold">{peso(order.total)}</span>
            </div>
          </section>

          {canAct && next.length > 0 && (
            <section className="card p-4">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {next.map((s) => (
                  <button
                    key={s}
                    className={s === 'cancelled' ? 'btn-danger' : s === next[0] || s === 'released' ? 'btn-primary' : 'btn-secondary'}
                    onClick={() => setConfirm(s)}
                    disabled={rpc.isPending}
                  >
                    {ACTION_LABEL[s]}
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>

        <div className="space-y-3">
          <section className="card space-y-2 p-4 text-sm">
            <Row k="From" v={order.location?.name} />
            <Row k="Type" v={order.fulfilment === 'delivery' ? 'Delivery' : 'Pick-up'} />
            {order.delivery_date && <Row k="Date" v={fmtDate(order.delivery_date)} />}
            {order.delivery_address && <Row k="Address" v={order.delivery_address} />}
            {order.customer_phone && <Row k="Phone" v={<a className="text-brand-700 underline" href={`tel:${order.customer_phone}`}>{order.customer_phone}</a>} />}
            {order.note && <Row k="Note" v={order.note} />}
            <Row k="By" v={who(order.created_by)} />
          </section>

          <section className="card p-4">
            <h2 className="mb-2 font-bold">Timeline</h2>
            <ol className="relative ml-2 border-l-2 border-steel-200">
              {history.map((h) => (
                <li key={h.id} className="mb-3 ml-4 last:mb-0">
                  <span className="absolute -left-[7px] mt-1.5 h-3 w-3 rounded-full border-2 border-white bg-brand-700" />
                  <div className="text-sm font-semibold">{ORDER_STATUS_LABEL[h.to_status]}</div>
                  <div className="truncate text-xs text-steel-500">
                    {fmtDateTime(h.changed_at)} · {who(h.changed_by)}
                  </div>
                  {h.note && <div className="text-xs text-steel-600">{h.note}</div>}
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>

      <Modal
        open={confirm !== null}
        onClose={() => !rpc.isPending && setConfirm(null)}
        title={confirm ? ACTION_LABEL[confirm] : ''}
        footer={
          <div className="grid grid-cols-2 gap-2">
            <button className="btn-secondary" onClick={() => setConfirm(null)} disabled={rpc.isPending}>
              Back
            </button>
            <button className={confirm === 'cancelled' ? 'btn-danger' : 'btn-primary'} onClick={() => confirm && run(confirm)} disabled={rpc.isPending}>
              {rpc.isPending ? 'Saving…' : 'Confirm'}
            </button>
          </div>
        }
      >
        <p className="mb-3 text-sm text-steel-700">
          {confirm === 'released' && 'Stock will be deducted from '}
          {confirm === 'confirmed' && 'Stock will be reserved at '}
          {confirm === 'cancelled' && (order.stock_reserved ? 'Reserved stock goes back to available at ' : 'Order will be closed. ')}
          {confirm && ['released', 'confirmed'].includes(confirm) && <b>{order.location?.name}</b>}
          {confirm === 'cancelled' && order.stock_reserved && <b>{order.location?.name}</b>}
          {confirm && !['released', 'confirmed', 'cancelled'].includes(confirm) && `${docNo('SO', order.order_no)} → ${ORDER_STATUS_LABEL[confirm]}`}
        </p>
        <label className="label" htmlFor="status-note">
          Note (optional)
        </label>
        <input id="status-note" className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
      </Modal>
    </div>
  );
}

function Row({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="flex">
      <span className="w-16 flex-none text-steel-500">{k}</span>
      <span className="min-w-0 flex-1 break-words font-medium">{v ?? '—'}</span>
    </div>
  );
}
