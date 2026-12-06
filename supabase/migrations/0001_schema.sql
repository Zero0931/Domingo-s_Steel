-- 0001_schema.sql — core tables for Doming's Steel Trading IMS
-- Ledger-first: every quantity change is a row in stock_movements.
-- stock_levels is maintained ONLY by the trigger on stock_movements.

create schema if not exists private;

-- ── Enums ────────────────────────────────────────────────────────────
create type public.app_role         as enum ('owner', 'staff', 'viewer');
create type public.product_category as enum ('pvc', 'roll', 'roofing');
create type public.location_type    as enum ('store', 'warehouse', 'yard');
create type public.movement_type    as enum (
  'receive', 'sale_release', 'transfer_out', 'transfer_in',
  'production_consume', 'production_output', 'adjust', 'return'
);
create type public.order_status     as enum ('pending', 'confirmed', 'preparing', 'ready', 'released', 'cancelled');
create type public.transfer_status  as enum ('draft', 'in_transit', 'received', 'cancelled');

-- ── Organisation ─────────────────────────────────────────────────────
create table public.branches (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique check (code ~ '^[A-Z0-9-]{2,20}$'),
  name       text not null check (length(trim(name)) between 1 and 80),
  address    text,
  is_active  boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.locations (
  id         uuid primary key default gen_random_uuid(),
  branch_id  uuid not null references public.branches(id) on delete restrict,
  code       text not null unique check (code ~ '^[A-Z0-9-]{2,24}$'),
  name       text not null check (length(trim(name)) between 1 and 80),
  type       public.location_type not null default 'warehouse',
  is_active  boolean not null default true,
  created_at timestamptz not null default now()
);
create index locations_branch_idx on public.locations(branch_id);

create table public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  full_name  text not null default '',
  role       public.app_role not null default 'viewer',
  branch_id  uuid references public.branches(id) on delete set null,
  created_at timestamptz not null default now()
);
create index profiles_branch_idx on public.profiles(branch_id);

-- ── Products ─────────────────────────────────────────────────────────
create table public.products (
  id            uuid primary key default gen_random_uuid(),
  sku           text not null unique check (length(trim(sku)) between 1 and 40),
  name          text not null check (length(trim(name)) between 1 and 120),
  category      public.product_category not null,
  subtype       text,                       -- e.g. Partition, Flooring, Rib-type, Coil
  finish        text,                       -- color / design
  length_cm     numeric(10,2) check (length_cm  is null or length_cm  > 0),
  width_cm      numeric(10,2) check (width_cm   is null or width_cm   > 0),
  thickness_mm  numeric(8,3)  check (thickness_mm is null or thickness_mm > 0),
  gauge         text,
  unit          text not null default 'pc' check (unit in ('pc', 'sheet', 'roll', 'kg', 'm', 'lm', 'box', 'set')),
  price         numeric(12,2) not null default 0 check (price >= 0),
  reorder_level numeric(14,3) not null default 0 check (reorder_level >= 0),
  specs         jsonb not null default '{}'::jsonb,
  is_sample     boolean not null default false,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index products_category_idx on public.products(category);

-- ── Stock ────────────────────────────────────────────────────────────
create table public.stock_levels (
  product_id  uuid not null references public.products(id)  on delete restrict,
  location_id uuid not null references public.locations(id) on delete restrict,
  on_hand     numeric(14,3) not null default 0,
  reserved    numeric(14,3) not null default 0,
  updated_at  timestamptz not null default now(),
  primary key (product_id, location_id),
  constraint stock_on_hand_nonneg check (on_hand >= 0),
  constraint stock_reserved_nonneg check (reserved >= 0),
  constraint stock_reserved_le_on_hand check (reserved <= on_hand)
);
create index stock_levels_location_idx on public.stock_levels(location_id);

create table public.stock_movements (
  id            bigint generated always as identity primary key,
  product_id    uuid not null references public.products(id)  on delete restrict,
  location_id   uuid not null references public.locations(id) on delete restrict,
  type          public.movement_type not null,
  qty           numeric(14,3) not null check (qty <> 0),   -- signed: + in, - out
  balance_after numeric(14,3),                              -- set by trigger
  ref_type      text check (ref_type in ('receipt', 'order', 'transfer', 'production', 'adjustment', 'opening')),
  ref_id        uuid,
  note          text,
  created_by    uuid references auth.users(id) on delete set null default auth.uid(),
  created_at    timestamptz not null default now()
);
create index stock_movements_product_idx  on public.stock_movements(product_id, created_at desc);
create index stock_movements_location_idx on public.stock_movements(location_id, created_at desc);
create index stock_movements_created_idx  on public.stock_movements(created_at desc);
create index stock_movements_ref_idx      on public.stock_movements(ref_type, ref_id);
create index stock_movements_created_by_idx on public.stock_movements(created_by);

-- ── Receipts (stock in from suppliers) ───────────────────────────────
create table public.receipts (
  id          uuid primary key default gen_random_uuid(),
  receipt_no  bigint generated always as identity unique,
  location_id uuid not null references public.locations(id) on delete restrict,
  supplier    text,
  ref_no      text,
  note        text,
  created_by  uuid references auth.users(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
create index receipts_location_idx on public.receipts(location_id);
create index receipts_created_by_idx on public.receipts(created_by);

create table public.receipt_items (
  id         uuid primary key default gen_random_uuid(),
  receipt_id uuid not null references public.receipts(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete restrict,
  qty        numeric(14,3) not null check (qty > 0),
  unit_cost  numeric(12,2) check (unit_cost is null or unit_cost >= 0)
);
create index receipt_items_receipt_idx on public.receipt_items(receipt_id);
create index receipt_items_product_idx on public.receipt_items(product_id);

-- ── Orders ───────────────────────────────────────────────────────────
create table public.orders (
  id               uuid primary key default gen_random_uuid(),
  order_no         bigint generated always as identity unique,
  branch_id        uuid not null references public.branches(id)  on delete restrict,
  location_id      uuid not null references public.locations(id) on delete restrict, -- fulfils from here
  customer_name    text not null check (length(trim(customer_name)) between 1 and 120),
  customer_phone   text,
  fulfilment       text not null default 'pickup' check (fulfilment in ('pickup', 'delivery')),
  delivery_address text,
  delivery_date    date,
  status           public.order_status not null default 'pending',
  stock_reserved   boolean not null default false,
  total            numeric(14,2) not null default 0,
  note             text,
  created_by       uuid references auth.users(id) on delete set null default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  released_at      timestamptz
);
create index orders_status_idx   on public.orders(status, created_at desc);
create index orders_branch_idx   on public.orders(branch_id);
create index orders_location_idx on public.orders(location_id);
create index orders_created_by_idx on public.orders(created_by);

create table public.order_items (
  id         uuid primary key default gen_random_uuid(),
  order_id   uuid not null references public.orders(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete restrict,
  qty        numeric(14,3) not null check (qty > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0)
);
create index order_items_order_idx   on public.order_items(order_id);
create index order_items_product_idx on public.order_items(product_id);

create table public.order_status_history (
  id          bigint generated always as identity primary key,
  order_id    uuid not null references public.orders(id) on delete cascade,
  from_status public.order_status,
  to_status   public.order_status not null,
  note        text,
  changed_by  uuid references auth.users(id) on delete set null default auth.uid(),
  changed_at  timestamptz not null default now()
);
create index order_status_history_order_idx on public.order_status_history(order_id, changed_at);
create index order_status_history_by_idx on public.order_status_history(changed_by);

-- ── Transfers between locations / branches ───────────────────────────
create table public.transfers (
  id               uuid primary key default gen_random_uuid(),
  transfer_no      bigint generated always as identity unique,
  from_location_id uuid not null references public.locations(id) on delete restrict,
  to_location_id   uuid not null references public.locations(id) on delete restrict,
  status           public.transfer_status not null default 'draft',
  note             text,
  created_by       uuid references auth.users(id) on delete set null default auth.uid(),
  created_at       timestamptz not null default now(),
  shipped_by       uuid references auth.users(id) on delete set null,
  shipped_at       timestamptz,
  received_by      uuid references auth.users(id) on delete set null,
  received_at      timestamptz,
  constraint transfers_distinct_locations check (from_location_id <> to_location_id)
);
create index transfers_status_idx on public.transfers(status, created_at desc);
create index transfers_from_idx   on public.transfers(from_location_id);
create index transfers_to_idx     on public.transfers(to_location_id);
create index transfers_created_by_idx  on public.transfers(created_by);
create index transfers_shipped_by_idx  on public.transfers(shipped_by);
create index transfers_received_by_idx on public.transfers(received_by);

create table public.transfer_items (
  id          uuid primary key default gen_random_uuid(),
  transfer_id uuid not null references public.transfers(id) on delete cascade,
  product_id  uuid not null references public.products(id) on delete restrict,
  qty         numeric(14,3) not null check (qty > 0)
);
create index transfer_items_transfer_idx on public.transfer_items(transfer_id);
create index transfer_items_product_idx  on public.transfer_items(product_id);

-- ── Production (Roll → Roofing) ──────────────────────────────────────
create table public.production_runs (
  id                uuid primary key default gen_random_uuid(),
  run_no            bigint generated always as identity unique,
  location_id       uuid not null references public.locations(id) on delete restrict,
  input_product_id  uuid not null references public.products(id) on delete restrict,
  input_qty         numeric(14,3) not null check (input_qty > 0),
  output_product_id uuid not null references public.products(id) on delete restrict,
  output_qty        numeric(14,3) not null check (output_qty > 0),
  note              text,
  created_by        uuid references auth.users(id) on delete set null default auth.uid(),
  created_at        timestamptz not null default now(),
  constraint production_distinct_products check (input_product_id <> output_product_id)
);
create index production_runs_location_idx on public.production_runs(location_id);
create index production_runs_input_idx    on public.production_runs(input_product_id);
create index production_runs_output_idx   on public.production_runs(output_product_id);
create index production_runs_created_by_idx on public.production_runs(created_by);

-- ── Triggers ─────────────────────────────────────────────────────────
create or replace function private.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger products_touch before update on public.products
  for each row execute function private.touch_updated_at();
create trigger orders_touch before update on public.orders
  for each row execute function private.touch_updated_at();

-- Applies each ledger row to stock_levels. Never lets on_hand go below 0
-- or below what is reserved for confirmed orders.
create or replace function private.apply_stock_movement()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_on_hand  numeric;
  v_reserved numeric;
  v_name     text;
begin
  insert into public.stock_levels (product_id, location_id)
  values (new.product_id, new.location_id)
  on conflict (product_id, location_id) do nothing;

  select on_hand, reserved into v_on_hand, v_reserved
  from public.stock_levels
  where product_id = new.product_id and location_id = new.location_id
  for update;

  if v_on_hand + new.qty < 0 then
    select name into v_name from public.products where id = new.product_id;
    raise exception 'INSUFFICIENT_STOCK'
      using errcode = 'P0001',
            detail  = format('%s: %s available', v_name, trim_scale(v_on_hand - v_reserved));
  end if;

  if v_on_hand + new.qty < v_reserved then
    select name into v_name from public.products where id = new.product_id;
    raise exception 'STOCK_RESERVED'
      using errcode = 'P0001',
            detail  = format('%s: %s reserved for orders', v_name, trim_scale(v_reserved));
  end if;

  update public.stock_levels
     set on_hand = on_hand + new.qty, updated_at = now()
   where product_id = new.product_id and location_id = new.location_id;

  new.balance_after := v_on_hand + new.qty;
  return new;
end $$;

create trigger stock_movements_apply before insert on public.stock_movements
  for each row execute function private.apply_stock_movement();

-- The ledger is append-only. Corrections are new 'adjust' rows.
create or replace function private.block_ledger_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'LEDGER_IMMUTABLE' using errcode = 'P0001';
end $$;

create trigger stock_movements_no_update before update or delete on public.stock_movements
  for each row execute function private.block_ledger_change();

-- New sign-ups get a viewer profile; the owner promotes them.
create or replace function private.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name, role)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)), 'viewer')
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

-- Always keep at least one owner.
create or replace function private.keep_one_owner()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.role = 'owner'
     and (tg_op = 'DELETE' or new.role <> 'owner')
     and not exists (select 1 from public.profiles where role = 'owner' and id <> old.id) then
    raise exception 'LAST_OWNER' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end $$;

create trigger profiles_keep_owner before update or delete on public.profiles
  for each row execute function private.keep_one_owner();
