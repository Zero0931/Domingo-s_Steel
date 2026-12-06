-- 0002_rls.sql — Row Level Security
-- Owner : read/write everything.
-- Staff : read catalog + all stock levels; read own-branch activity; writes only via RPC (own branch).
-- Viewer: read everything, write nothing.
-- Ledger/document tables have NO insert/update/delete policies: all writes go through
-- SECURITY DEFINER RPCs in 0003_rpc.sql.

-- ── Helpers (private schema is not exposed by the API) ───────────────
create or replace function private.user_role()
returns public.app_role language sql stable security definer set search_path = '' as $$
  select role from public.profiles where id = auth.uid()
$$;

create or replace function private.user_branch()
returns uuid language sql stable security definer set search_path = '' as $$
  select branch_id from public.profiles where id = auth.uid()
$$;

create or replace function private.location_branch(p_location_id uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select branch_id from public.locations where id = p_location_id
$$;

-- Can the current user SEE activity at this location?
create or replace function private.can_read_location(p_location_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select case private.user_role()
    when 'owner'  then true
    when 'viewer' then true
    when 'staff'  then private.location_branch(p_location_id) = private.user_branch()
    else false
  end
$$;

-- Can the current user RECORD activity at this location?
create or replace function private.can_write_location(p_location_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select case private.user_role()
    when 'owner' then true
    when 'staff' then private.location_branch(p_location_id) = private.user_branch()
    else false
  end
$$;

revoke all on schema private from public, anon;
grant usage on schema private to authenticated;
revoke all on all functions in schema private from public, anon;
grant execute on function
  private.user_role(), private.user_branch(), private.location_branch(uuid),
  private.can_read_location(uuid), private.can_write_location(uuid)
  to authenticated;

-- ── Enable RLS everywhere ────────────────────────────────────────────
alter table public.branches             enable row level security;
alter table public.locations            enable row level security;
alter table public.profiles             enable row level security;
alter table public.products             enable row level security;
alter table public.stock_levels         enable row level security;
alter table public.stock_movements      enable row level security;
alter table public.receipts             enable row level security;
alter table public.receipt_items        enable row level security;
alter table public.orders               enable row level security;
alter table public.order_items          enable row level security;
alter table public.order_status_history enable row level security;
alter table public.transfers            enable row level security;
alter table public.transfer_items       enable row level security;
alter table public.production_runs      enable row level security;

-- Anonymous users get nothing.
revoke all on all tables in schema public from anon;

-- ── Catalog: everyone with a profile reads, owner writes ─────────────
create policy branches_read on public.branches for select to authenticated
  using ((select private.user_role()) is not null);
create policy branches_owner_insert on public.branches for insert to authenticated
  with check ((select private.user_role()) = 'owner');
create policy branches_owner_update on public.branches for update to authenticated
  using ((select private.user_role()) = 'owner') with check ((select private.user_role()) = 'owner');

create policy locations_read on public.locations for select to authenticated
  using ((select private.user_role()) is not null);
create policy locations_owner_insert on public.locations for insert to authenticated
  with check ((select private.user_role()) = 'owner');
create policy locations_owner_update on public.locations for update to authenticated
  using ((select private.user_role()) = 'owner') with check ((select private.user_role()) = 'owner');

create policy products_read on public.products for select to authenticated
  using ((select private.user_role()) is not null);
create policy products_owner_insert on public.products for insert to authenticated
  with check ((select private.user_role()) = 'owner');
create policy products_owner_update on public.products for update to authenticated
  using ((select private.user_role()) = 'owner') with check ((select private.user_role()) = 'owner');

-- Profiles: read own or (if you have a profile) everyone's name/role; owner edits.
create policy profiles_read on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select private.user_role()) is not null);
create policy profiles_owner_update on public.profiles for update to authenticated
  using ((select private.user_role()) = 'owner') with check ((select private.user_role()) = 'owner');

-- ── Stock: all signed-in roles see every location's levels ───────────
create policy stock_levels_read on public.stock_levels for select to authenticated
  using ((select private.user_role()) is not null);

-- ── Activity: scoped by branch for staff ─────────────────────────────
create policy stock_movements_read on public.stock_movements for select to authenticated
  using (private.can_read_location(location_id));

create policy receipts_read on public.receipts for select to authenticated
  using (private.can_read_location(location_id));
create policy receipt_items_read on public.receipt_items for select to authenticated
  using (exists (select 1 from public.receipts r where r.id = receipt_id and private.can_read_location(r.location_id)));

create policy orders_read on public.orders for select to authenticated
  using (private.can_read_location(location_id));
create policy order_items_read on public.order_items for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id and private.can_read_location(o.location_id)));
create policy order_status_history_read on public.order_status_history for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id and private.can_read_location(o.location_id)));

create policy transfers_read on public.transfers for select to authenticated
  using (private.can_read_location(from_location_id) or private.can_read_location(to_location_id));
create policy transfer_items_read on public.transfer_items for select to authenticated
  using (exists (select 1 from public.transfers t where t.id = transfer_id
                 and (private.can_read_location(t.from_location_id) or private.can_read_location(t.to_location_id))));

create policy production_runs_read on public.production_runs for select to authenticated
  using (private.can_read_location(location_id));

-- Table privileges: read for authenticated; only catalog tables are directly writable (RLS still applies).
grant select on all tables in schema public to authenticated;
revoke insert, update, delete on all tables in schema public from authenticated;
grant insert, update on public.branches, public.locations, public.products to authenticated;
grant update on public.profiles to authenticated;
