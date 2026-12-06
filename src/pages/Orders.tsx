import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Plus, Truck } from 'lucide-react';
import { useOrders } from '@/lib/queries';
import { useScope } from '@/lib/scope';
import { useAuth } from '@/lib/auth';
import { docNo, fmtDate, fmtDateTime, peso } from '@/lib/format';
import { OrderBadge, PageHeader, QueryState, Tabs } from '@/components/ui';
import type { OrderStatus } from '@/types/db';

type Tab = 'open' | OrderStatus | 'all';
const OPEN: OrderStatus[] = ['pending', 'confirmed', 'preparing', 'ready'];

export default function OrdersPage() {
  const [params, setParams] = useSearchParams();
  const { canWrite } = useAuth();
  const scope = useScope();
  const tab = (params.get('status') as Tab) || 'open';

  const statuses = useMemo<OrderStatus[] | undefined>(
    () => (tab === 'open' ? OPEN : tab === 'all' ? undefined : [tab]),
    [tab],
  );
  const orders = useOrders({ statuses, locationIds: scope.locationIds ?? undefined });
  const openCount = useOrders({ statuses: OPEN, locationIds: scope.locationIds ?? undefined });

  return (
    <div>
      <PageHeader
        title="Orders"
        actions={
          canWrite && (
            <Link to="/orders/new" className="btn-primary btn-sm">
              <Plus className="h-4 w-4" aria-hidden />
              <span>New order</span>
            </Link>
          )
        }
      />
      <Tabs<Tab>
        value={tab}
        onChange={(v) => setParams(v === 'open' ? {} : { status: v }, { replace: true })}
        options={[
          { value: 'open', label: 'Open', count: openCount.data?.length },
          { value: 'pending', label: 'Pending' },
          { value: 'confirmed', label: 'Confirmed' },
          { value: 'preparing', label: 'Preparing' },
          { value: 'ready', label: 'Ready' },
          { value: 'released', label: 'Released' },
          { value: 'cancelled', label: 'Cancelled' },
          { value: 'all', label: 'All' },
        ]}
      />
      <QueryState q={orders} empty={{ when: (d) => d.length === 0, title: 'No orders' }}>
        {(list) => (
          <ul className="space-y-2">
            {list.map((o) => (
              <li key={o.id}>
                <Link to={`/orders/${o.id}`} className="card block p-3 transition-shadow duration-150 hover:shadow-md sm:p-4">
                  <div className="flex items-start">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center">
                        <span className="mr-2 font-mono text-xs text-steel-500">{docNo('SO', o.order_no)}</span>
                        <OrderBadge s={o.status} />
                        {o.fulfilment === 'delivery' && (
                          <span className="chip ml-1 bg-steel-100 text-steel-700">
                            <Truck className="mr-1 h-3 w-3" aria-hidden />
                            {o.delivery_date ? fmtDate(o.delivery_date) : 'Delivery'}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 truncate font-semibold">{o.customer_name}</div>
                      <div className="truncate text-xs text-steel-500">
                        {(o.items ?? []).map((i) => `${i.product?.name ?? '?'} ×${i.qty}`).join(', ')}
                      </div>
                    </div>
                    <div className="ml-3 flex-none text-right">
                      <div className="font-bold">{peso(o.total)}</div>
                      <div className="text-xs text-steel-500">{o.location?.name}</div>
                      <div className="text-xs text-steel-400">{fmtDateTime(o.created_at)}</div>
                    </div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </QueryState>
    </div>
  );
}
