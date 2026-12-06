import type { Category, MovementType, OrderStatus, TransferStatus, Unit } from '@/types/db';

const pesoFmt = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', minimumFractionDigits: 2 });
const numFmt = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 3 });
const compactFmt = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 1, notation: 'compact' });

export const peso = (n: number | null | undefined) => pesoFmt.format(Number(n) || 0);

/** Short peso for tiles: ₱1.2M */
export const pesoShort = (n: number) => {
  const v = Number(n) || 0;
  return Math.abs(v) < 100000 ? peso(v).replace(/\.00$/, '') : `₱${compactFmt.format(v)}`;
};

export const num = (n: number | null | undefined) => numFmt.format(Number(n) || 0);

export const UNIT_LABEL: Record<Unit, string> = {
  pc: 'pcs',
  sheet: 'sheets',
  roll: 'rolls',
  kg: 'kg',
  m: 'm',
  lm: 'lin. m',
  box: 'boxes',
  set: 'sets',
};

export const UNIT_ONE: Record<Unit, string> = {
  pc: 'pc',
  sheet: 'sheet',
  roll: 'roll',
  kg: 'kg',
  m: 'm',
  lm: 'lin. m',
  box: 'box',
  set: 'set',
};

export const qty = (n: number | null | undefined, unit?: Unit | null) =>
  unit ? `${num(n)} ${UNIT_LABEL[unit] ?? unit}` : num(n);

/** Whole-number units must not accept decimals. */
export const isWholeUnit = (unit: Unit) => ['pc', 'sheet', 'roll', 'box', 'set'].includes(unit);

export const CATEGORY_LABEL: Record<Category, string> = { pvc: 'PVC', roll: 'Roll', roofing: 'Roofing' };
export const CATEGORIES: Category[] = ['pvc', 'roll', 'roofing'];

export const MOVEMENT_LABEL: Record<MovementType, string> = {
  receive: 'Received',
  sale_release: 'Released',
  transfer_out: 'Transfer out',
  transfer_in: 'Transfer in',
  production_consume: 'Used (production)',
  production_output: 'Produced',
  adjust: 'Adjusted',
  return: 'Returned',
};

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  pending: 'Pending',
  confirmed: 'Confirmed',
  preparing: 'Preparing',
  ready: 'Ready',
  released: 'Released',
  cancelled: 'Cancelled',
};

export const TRANSFER_STATUS_LABEL: Record<TransferStatus, string> = {
  draft: 'Draft',
  in_transit: 'In transit',
  received: 'Received',
  cancelled: 'Cancelled',
};

/** Next allowed order statuses — mirrors public.set_order_status in SQL. */
export const NEXT_ORDER_STATUS: Record<OrderStatus, OrderStatus[]> = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['preparing', 'ready', 'released', 'cancelled'],
  preparing: ['ready', 'released', 'cancelled'],
  ready: ['released', 'cancelled'],
  released: [],
  cancelled: [],
};

export const docNo = (prefix: string, n: number) => `${prefix}-${String(n).padStart(5, '0')}`;

const dateFmt = new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
const timeFmt = new Intl.DateTimeFormat('en-PH', { hour: 'numeric', minute: '2-digit' });

export const fmtDate = (iso: string | null | undefined) => (iso ? dateFmt.format(new Date(iso)) : '—');

export const fmtDateTime = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const d = new Date(iso);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  return sameDay ? `Today ${timeFmt.format(d)}` : `${dateFmt.format(d)} ${timeFmt.format(d)}`;
};

export const size = (p: { length_cm: number | null; width_cm: number | null; thickness_mm: number | null }) =>
  [
    p.length_cm && p.width_cm ? `${num(p.length_cm)}×${num(p.width_cm)} cm` : p.width_cm ? `${num(p.width_cm)} cm wide` : null,
    p.thickness_mm ? `${num(p.thickness_mm)} mm` : null,
  ]
    .filter(Boolean)
    .join(' · ');

/** Start of today in local time, as ISO. */
export const startOfToday = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
};
