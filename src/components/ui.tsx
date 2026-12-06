import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, CircleAlert, Inbox, RefreshCw, X } from 'lucide-react';
import { toAppError } from '@/lib/errors';
import { CATEGORY_LABEL, ORDER_STATUS_LABEL, TRANSFER_STATUS_LABEL } from '@/lib/format';
import type { Category, OrderStatus, TransferStatus } from '@/types/db';

export function PageHeader({ title, back, actions, sub }: { title: string; back?: string; actions?: ReactNode; sub?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between">
      <div className="mb-2 mr-3 flex min-w-0 items-center">
        {back && (
          <Link to={back} className="-ml-2 mr-1 flex h-10 w-10 flex-none items-center justify-center rounded-lg text-steel-600 hover:bg-steel-100" aria-label="Back">
            <ChevronLeft className="h-5 w-5" />
          </Link>
        )}
        <div className="min-w-0">
          <h1 className="line-clamp-2 break-words text-xl font-bold leading-tight text-steel-900 sm:text-2xl">{title}</h1>
          {sub && <div className="mt-0.5 truncate text-sm text-steel-500">{sub}</div>}
        </div>
      </div>
      {actions && <div className="mb-2 flex flex-wrap items-center space-x-2">{actions}</div>}
    </div>
  );
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`skeleton ${className}`} aria-hidden />;
}

export function ListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="space-y-2" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="card flex items-center p-4">
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-3 w-1/3" />
          </div>
          <Skeleton className="ml-4 h-6 w-16" />
        </div>
      ))}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const e = toAppError(error);
  return (
    <div className="card animate-fade-in p-6 text-center" role="alert">
      <CircleAlert className="mx-auto h-8 w-8 text-brand-600" aria-hidden />
      <p className="mt-2 font-semibold">{e.message}</p>
      {e.detail && <p className="mt-1 text-sm text-steel-600">{e.detail}</p>}
      {onRetry && (
        <button className="btn-secondary mt-4" onClick={onRetry}>
          <RefreshCw className="h-4 w-4" aria-hidden />
          <span>Retry</span>
        </button>
      )}
    </div>
  );
}

export function EmptyState({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="card animate-fade-in p-8 text-center text-steel-500">
      <Inbox className="mx-auto h-8 w-8" aria-hidden />
      <p className="mt-2 text-sm font-medium">{title}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** Loading / error / empty wrapper for a query. */
export function QueryState<T>({
  q,
  empty,
  children,
  skeletonRows,
}: {
  q: { data: T | undefined; isLoading: boolean; error: unknown; refetch: () => unknown };
  empty?: { when: (d: T) => boolean; title: string; action?: ReactNode };
  children: (data: T) => ReactNode;
  skeletonRows?: number;
}) {
  if (q.isLoading && q.data === undefined) return <ListSkeleton rows={skeletonRows} />;
  if (q.error && q.data === undefined) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (q.data === undefined) return <ListSkeleton rows={skeletonRows} />;
  if (empty && empty.when(q.data)) return <EmptyState title={empty.title} action={empty.action} />;
  return <>{children(q.data)}</>;
}

const CAT_CLASS: Record<Category, string> = {
  pvc: 'bg-blue-50 text-blue-800',
  roll: 'bg-orange-50 text-orange-800',
  roofing: 'bg-green-50 text-green-800',
};
export const CategoryBadge = ({ c }: { c: Category }) => <span className={`chip ${CAT_CLASS[c]}`}>{CATEGORY_LABEL[c]}</span>;

const ORDER_CLASS: Record<OrderStatus, string> = {
  pending: 'bg-amber-50 text-amber-800',
  confirmed: 'bg-blue-50 text-blue-800',
  preparing: 'bg-indigo-50 text-indigo-800',
  ready: 'bg-teal-50 text-teal-800',
  released: 'bg-green-50 text-green-800',
  cancelled: 'bg-steel-100 text-steel-600',
};
export const OrderBadge = ({ s }: { s: OrderStatus }) => <span className={`chip ${ORDER_CLASS[s]}`}>{ORDER_STATUS_LABEL[s]}</span>;

const TRANSFER_CLASS: Record<TransferStatus, string> = {
  draft: 'bg-steel-100 text-steel-700',
  in_transit: 'bg-amber-50 text-amber-800',
  received: 'bg-green-50 text-green-800',
  cancelled: 'bg-steel-100 text-steel-600',
};
export const TransferBadge = ({ s }: { s: TransferStatus }) => <span className={`chip ${TRANSFER_CLASS[s]}`}>{TRANSFER_STATUS_LABEL[s]}</span>;

export function Field({ label, error, children, hint }: { label: string; error?: string; hint?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="label">
        {label}
      </label>
      {children(id)}
      {error ? (
        <p className="mt-1 text-xs font-medium text-red-600" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1 text-xs text-steel-500">{hint}</p>
      ) : null}
    </div>
  );
}

/** Horizontal scrollable tabs (works on small screens). */
export function Tabs<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; count?: number }[] }) {
  return (
    <div className="-mx-4 mb-4 overflow-x-auto px-4" role="tablist">
      <div className="inline-flex rounded-lg bg-steel-100 p-1">
        {options.map((o) => (
          <button
            key={o.value}
            role="tab"
            aria-selected={value === o.value}
            onClick={() => onChange(o.value)}
            className={`min-h-[36px] whitespace-nowrap rounded-md px-3 text-sm font-semibold transition-colors duration-150 ${
              value === o.value ? 'bg-white text-steel-900 shadow-sm' : 'text-steel-600 hover:text-steel-900'
            }`}
          >
            {o.label}
            {o.count !== undefined && o.count > 0 && <span className="ml-1.5 rounded-full bg-brand-700 px-1.5 text-xs text-white">{o.count}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Bottom sheet on phones, centered dialog on larger screens. */
export function Modal({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeRef.current();
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    ref.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      prev?.focus?.();
    };
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed bottom-0 left-0 right-0 top-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div className="absolute bottom-0 left-0 right-0 top-0 animate-fade-in bg-black/40" onClick={onClose} aria-hidden />
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="safe-bottom relative flex max-h-[90vh] w-full animate-slide-up flex-col rounded-t-2xl bg-white shadow-xl focus:outline-none sm:max-w-lg sm:rounded-2xl"
      >
        <div className="flex items-center justify-between border-b border-steel-100 px-4 py-3">
          <h2 className="min-w-0 truncate pr-2 text-base font-bold">{title}</h2>
          <button className="flex h-10 w-10 flex-none items-center justify-center rounded-lg hover:bg-steel-100" onClick={onClose} aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="overflow-y-auto px-4 py-4">{children}</div>
        {footer && <div className="border-t border-steel-100 px-4 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export function StatTile({ label, value, sub, tone = 'default', to }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'default' | 'warn' | 'good'; to?: string }) {
  const toneClass = tone === 'warn' ? 'text-brand-700' : tone === 'good' ? 'text-green-700' : 'text-steel-900';
  const body = (
    <>
      <div className="truncate text-xs font-semibold uppercase tracking-wide text-steel-500">{label}</div>
      <div className={`mt-1 truncate text-2xl font-extrabold leading-tight ${toneClass}`}>{value}</div>
      {sub && <div className="mt-0.5 truncate text-xs text-steel-500">{sub}</div>}
    </>
  );
  return to ? (
    <Link to={to} className="card block min-w-0 p-4 transition-shadow duration-150 hover:shadow-md">
      {body}
    </Link>
  ) : (
    <div className="card min-w-0 p-4">{body}</div>
  );
}
