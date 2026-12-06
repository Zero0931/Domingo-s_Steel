import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, Plus } from 'lucide-react';
import { useRpc, useTransfers } from '@/lib/queries';
import { useScope } from '@/lib/scope';
import { useAuth } from '@/lib/auth';
import { docNo, fmtDateTime, qty } from '@/lib/format';
import { useToast } from '@/components/Toast';
import { Modal, PageHeader, QueryState, Tabs, TransferBadge } from '@/components/ui';
import type { Transfer, TransferStatus } from '@/types/db';

type Tab = TransferStatus | 'all';
type Action = { t: Transfer; kind: 'receive' | 'cancel' | 'ship' };

export default function TransfersPage() {
  const [params, setParams] = useSearchParams();
  const { canWrite } = useAuth();
  const scope = useScope();
  const toast = useToast();
  const tab = (params.get('status') as Tab) || 'in_transit';
  const statuses = useMemo(() => (tab === 'all' ? undefined : [tab]), [tab]);
  const transfers = useTransfers({ statuses });
  const inTransit = useTransfers({ statuses: ['in_transit'] });
  const [action, setAction] = useState<Action | null>(null);

  const receive = useRpc<{ p_transfer_id: string }>('receive_transfer');
  const cancel = useRpc<{ p_transfer_id: string }>('cancel_transfer');
  const ship = useRpc<{ p_transfer_id: string }>('ship_transfer');
  const busy = receive.isPending || cancel.isPending || ship.isPending;

  const writable = useMemo(() => new Set(scope.writableLocations.map((l) => l.id)), [scope.writableLocations]);
  const canWriteAt = (id: string) => canWrite && writable.has(id);

  const visible = useMemo(() => {
    const ids = scope.locationIds ? new Set(scope.locationIds) : null;
    return transfers.data?.filter((t) => !ids || ids.has(t.from_location_id) || ids.has(t.to_location_id));
  }, [transfers.data, scope.locationIds]);

  const run = () => {
    if (!action) return;
    const m = action.kind === 'receive' ? receive : action.kind === 'cancel' ? cancel : ship;
    m.mutate(
      { p_transfer_id: action.t.id },
      {
        onSuccess: () => {
          toast.success(`${docNo('TR', action.t.transfer_no)} ${action.kind === 'receive' ? 'received' : action.kind === 'cancel' ? 'cancelled' : 'shipped'}`);
          setAction(null);
        },
        onError: (e) => toast.error(e),
      },
    );
  };

  return (
    <div>
      <PageHeader
        title="Transfers"
        actions={
          canWrite && (
            <Link to="/transfers/new" className="btn-primary btn-sm">
              <Plus className="h-4 w-4" aria-hidden />
              <span>New transfer</span>
            </Link>
          )
        }
      />
      <Tabs<Tab>
        value={tab}
        onChange={(v) => setParams(v === 'in_transit' ? {} : { status: v }, { replace: true })}
        options={[
          { value: 'in_transit', label: 'In transit', count: inTransit.data?.length },
          { value: 'draft', label: 'Draft' },
          { value: 'received', label: 'Received' },
          { value: 'cancelled', label: 'Cancelled' },
          { value: 'all', label: 'All' },
        ]}
      />
      <QueryState q={{ ...transfers, data: visible }} empty={{ when: (d) => d.length === 0, title: 'No transfers' }}>
        {(list) => (
          <ul className="space-y-2">
            {list.map((t) => (
              <li key={t.id} className="card p-3 sm:p-4">
                <div className="flex flex-wrap items-center">
                  <span className="mr-2 font-mono text-xs text-steel-500">{docNo('TR', t.transfer_no)}</span>
                  <TransferBadge s={t.status} />
                  <span className="ml-auto pl-2 text-xs text-steel-400">{fmtDateTime(t.shipped_at ?? t.created_at)}</span>
                </div>
                <div className="mt-2 flex items-center font-semibold">
                  <span className="min-w-0 truncate">{scope.locationName(t.from_location_id)}</span>
                  <ArrowRight className="mx-2 h-4 w-4 flex-none text-steel-400" aria-hidden />
                  <span className="min-w-0 truncate">{scope.locationName(t.to_location_id)}</span>
                </div>
                <ul className="mt-1 text-sm text-steel-600">
                  {(t.items ?? []).map((i) => (
                    <li key={i.product_id} className="flex">
                      <span className="min-w-0 flex-1 truncate">{i.product?.name}</span>
                      <span className="ml-2 flex-none font-semibold">{qty(i.qty, i.product?.unit)}</span>
                    </li>
                  ))}
                </ul>
                {t.note && <p className="mt-1 text-xs text-steel-500">{t.note}</p>}
                {(t.status === 'in_transit' || t.status === 'draft') && (
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    {canWriteAt(t.from_location_id) ? (
                      <button className="btn-danger btn-sm" onClick={() => setAction({ t, kind: 'cancel' })} disabled={busy}>
                        Cancel
                      </button>
                    ) : (
                      <span />
                    )}
                    {t.status === 'in_transit' && canWriteAt(t.to_location_id) && (
                      <button className="btn-primary btn-sm" onClick={() => setAction({ t, kind: 'receive' })} disabled={busy}>
                        Receive
                      </button>
                    )}
                    {t.status === 'draft' && canWriteAt(t.from_location_id) && (
                      <button className="btn-primary btn-sm" onClick={() => setAction({ t, kind: 'ship' })} disabled={busy}>
                        Ship
                      </button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </QueryState>

      <Modal
        open={action !== null}
        onClose={() => !busy && setAction(null)}
        title={action ? `${action.kind === 'receive' ? 'Receive' : action.kind === 'cancel' ? 'Cancel' : 'Ship'} ${docNo('TR', action.t.transfer_no)}` : ''}
        footer={
          <div className="grid grid-cols-2 gap-2">
            <button className="btn-secondary" onClick={() => setAction(null)} disabled={busy}>
              Back
            </button>
            <button className={action?.kind === 'cancel' ? 'btn-danger' : 'btn-primary'} onClick={run} disabled={busy}>
              {busy ? 'Saving…' : 'Confirm'}
            </button>
          </div>
        }
      >
        {action && (
          <p className="text-sm text-steel-700">
            {action.kind === 'receive' && <>Adds stock to <b>{scope.locationName(action.t.to_location_id)}</b>.</>}
            {action.kind === 'ship' && <>Deducts stock from <b>{scope.locationName(action.t.from_location_id)}</b>.</>}
            {action.kind === 'cancel' &&
              (action.t.status === 'in_transit' ? (
                <>Returns stock to <b>{scope.locationName(action.t.from_location_id)}</b>.</>
              ) : (
                'Draft will be closed.'
              ))}
          </p>
        )}
      </Modal>
    </div>
  );
}
