-- 0003_rpc.sql — every stock-changing action. Each function is one transaction.
-- Errors are raised with a CODE as the message (UI maps it) and a human detail.
--   NOT_ALLOWED, INVALID_INPUT, NOT_FOUND, BAD_STATUS, INSUFFICIENT_STOCK, STOCK_RESERVED

-- ── Internal helpers ─────────────────────────────────────────────────
create or replace function private.assert_can_write(p_location_id uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_location_id is null or not exists (select 1 from public.locations where id = p_location_id and is_active) then
    raise exception 'NOT_FOUND' using errcode = 'P0001', detail = 'Location not found';
  end if;
  if not coalesce(private.can_write_location(p_location_id), false) then
    raise exception 'NOT_ALLOWED' using errcode = 'P0001', detail = 'No access to this location';
  end if;
end $$;

-- Parses [{product_id, qty, unit_price?, unit_cost?}] into rows, merging duplicates.
create or replace function private.parse_items(p_items jsonb)
returns table (product_id uuid, qty numeric, unit_price numeric, unit_cost numeric)
language plpgsql security definer set search_path = '' as $$
declare
  e        jsonb;
  v_pid    uuid;
  v_qty    numeric;
  v_price  numeric;
  v_cost   numeric;
  v_pids   uuid[]    := '{}';
  v_qtys   numeric[] := '{}';
  v_prices numeric[] := '{}';
  v_costs  numeric[] := '{}';
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'INVALID_INPUT' using errcode = 'P0001', detail = 'Add at least one item';
  end if;
  if jsonb_array_length(p_items) > 200 then
    raise exception 'INVALID_INPUT' using errcode = 'P0001', detail = 'Too many items (max 200)';
  end if;

  for e in select value from jsonb_array_elements(p_items) loop
    begin
      v_pid   := (e ->> 'product_id')::uuid;
      v_qty   := (e ->> 'qty')::numeric;
      v_price := nullif(e ->> 'unit_price', '')::numeric;
      v_cost  := nullif(e ->> 'unit_cost', '')::numeric;
    exception when invalid_text_representation or numeric_value_out_of_range then
      raise exception 'INVALID_INPUT' using errcode = 'P0001', detail = 'Invalid item or quantity';
    end;
    if v_pid is null or v_qty is null or v_qty <= 0 or v_qty > 1000000
       or coalesce(v_price, 0) < 0 or coalesce(v_cost, 0) < 0 then
      raise exception 'INVALID_INPUT' using errcode = 'P0001', detail = 'Quantities must be more than 0';
    end if;
    v_pids   := v_pids   || v_pid;
    v_qtys   := v_qtys   || v_qty;
    v_prices := v_prices || v_price;
    v_costs  := v_costs  || v_cost;
  end loop;

  if exists (select 1 from unnest(v_pids) u(pid)
             where not exists (select 1 from public.products p where p.id = u.pid and p.is_active)) then
    raise exception 'NOT_FOUND' using errcode = 'P0001', detail = 'Product not found or inactive';
  end if;

  return query
    select u.pid, sum(u.q), max(u.pr), max(u.c)
    from unnest(v_pids, v_qtys, v_prices, v_costs) as u(pid, q, pr, c)
    group by u.pid;
end $$;

create or replace function private.clean_text(p text, p_max int default 500)
returns text language sql immutable set search_path = '' as $$
  select nullif(left(trim(coalesce(p, '')), p_max), '')
$$;

-- ── Receive stock (supplier delivery) ────────────────────────────────
create or replace function public.receive_stock(
  p_location_id uuid, p_items jsonb,
  p_supplier text default null, p_ref_no text default null, p_note text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  r record;
begin
  perform private.assert_can_write(p_location_id);

  insert into public.receipts (location_id, supplier, ref_no, note)
  values (p_location_id, private.clean_text(p_supplier, 120), private.clean_text(p_ref_no, 60), private.clean_text(p_note))
  returning id into v_id;

  for r in select * from private.parse_items(p_items) loop
    insert into public.receipt_items (receipt_id, product_id, qty, unit_cost)
    values (v_id, r.product_id, r.qty, r.unit_cost);
    insert into public.stock_movements (product_id, location_id, type, qty, ref_type, ref_id, note)
    values (r.product_id, p_location_id, 'receive', r.qty, 'receipt', v_id, private.clean_text(p_supplier, 120));
  end loop;

  return v_id;
end $$;

-- ── Orders ───────────────────────────────────────────────────────────
create or replace function public.create_order(
  p_location_id uuid, p_customer_name text, p_items jsonb,
  p_customer_phone text default null, p_fulfilment text default 'pickup',
  p_delivery_address text default null, p_delivery_date date default null, p_note text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id    uuid;
  v_total numeric := 0;
  r record;
begin
  perform private.assert_can_write(p_location_id);
  if private.clean_text(p_customer_name, 120) is null then
    raise exception 'INVALID_INPUT' using errcode = 'P0001', detail = 'Customer name is required';
  end if;
  if coalesce(p_fulfilment, 'pickup') not in ('pickup', 'delivery') then
    raise exception 'INVALID_INPUT' using errcode = 'P0001', detail = 'Choose pickup or delivery';
  end if;
  if p_fulfilment = 'delivery' and private.clean_text(p_delivery_address) is null then
    raise exception 'INVALID_INPUT' using errcode = 'P0001', detail = 'Delivery address is required';
  end if;

  insert into public.orders (branch_id, location_id, customer_name, customer_phone, fulfilment,
                             delivery_address, delivery_date, note)
  values (private.location_branch(p_location_id), p_location_id, private.clean_text(p_customer_name, 120),
          private.clean_text(p_customer_phone, 40), coalesce(p_fulfilment, 'pickup'),
          private.clean_text(p_delivery_address), p_delivery_date, private.clean_text(p_note))
  returning id into v_id;

  for r in select i.*, p.price from private.parse_items(p_items) i join public.products p on p.id = i.product_id loop
    insert into public.order_items (order_id, product_id, qty, unit_price)
    values (v_id, r.product_id, r.qty, coalesce(r.unit_price, r.price));
    v_total := v_total + r.qty * coalesce(r.unit_price, r.price);
  end loop;

  update public.orders set total = round(v_total, 2) where id = v_id;
  insert into public.order_status_history (order_id, from_status, to_status) values (v_id, null, 'pending');
  return v_id;
end $$;

-- pending → confirmed (reserves) → preparing → ready → released (deducts)
-- any non-final → cancelled (frees reservation)
create or replace function public.set_order_status(
  p_order_id uuid, p_status public.order_status, p_note text default null
) returns void language plpgsql security definer set search_path = '' as $$
declare
  o record;
  r record;
  v_avail numeric;
  v_name text;
  v_ok boolean;
begin
  select * into o from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001', detail = 'Order not found';
  end if;
  perform private.assert_can_write(o.location_id);

  v_ok := case o.status
    when 'pending'   then p_status in ('confirmed', 'cancelled')
    when 'confirmed' then p_status in ('preparing', 'ready', 'released', 'cancelled')
    when 'preparing' then p_status in ('ready', 'released', 'cancelled')
    when 'ready'     then p_status in ('released', 'cancelled')
    else false
  end;
  if not v_ok then
    raise exception 'BAD_STATUS' using errcode = 'P0001',
      detail = format('Cannot move from %s to %s', o.status, p_status);
  end if;

  -- Reserve on confirm
  if p_status = 'confirmed' then
    for r in select product_id, sum(qty) qty from public.order_items where order_id = o.id group by product_id loop
      insert into public.stock_levels (product_id, location_id) values (r.product_id, o.location_id)
      on conflict (product_id, location_id) do nothing;
      select on_hand - reserved into v_avail from public.stock_levels
       where product_id = r.product_id and location_id = o.location_id for update;
      if v_avail < r.qty then
        select name into v_name from public.products where id = r.product_id;
        raise exception 'INSUFFICIENT_STOCK' using errcode = 'P0001',
          detail = format('%s: %s available', v_name, trim_scale(v_avail));
      end if;
      update public.stock_levels set reserved = reserved + r.qty, updated_at = now()
       where product_id = r.product_id and location_id = o.location_id;
    end loop;
    update public.orders set stock_reserved = true where id = o.id;
  end if;

  -- Release: free reservation, then write the ledger out-movement
  if p_status = 'released' then
    for r in select product_id, sum(qty) qty from public.order_items where order_id = o.id group by product_id loop
      if o.stock_reserved then
        update public.stock_levels set reserved = reserved - r.qty, updated_at = now()
         where product_id = r.product_id and location_id = o.location_id;
      end if;
      insert into public.stock_movements (product_id, location_id, type, qty, ref_type, ref_id, note)
      values (r.product_id, o.location_id, 'sale_release', -r.qty, 'order', o.id, o.customer_name);
    end loop;
    update public.orders set stock_reserved = false, released_at = now() where id = o.id;
  end if;

  if p_status = 'cancelled' and o.stock_reserved then
    for r in select product_id, sum(qty) qty from public.order_items where order_id = o.id group by product_id loop
      update public.stock_levels set reserved = reserved - r.qty, updated_at = now()
       where product_id = r.product_id and location_id = o.location_id;
    end loop;
    update public.orders set stock_reserved = false where id = o.id;
  end if;

  update public.orders set status = p_status where id = o.id;
  insert into public.order_status_history (order_id, from_status, to_status, note)
  values (o.id, o.status, p_status, private.clean_text(p_note));
end $$;

-- ── Transfers ────────────────────────────────────────────────────────
create or replace function public.ship_transfer(p_transfer_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  t record;
  r record;
begin
  select * into t from public.transfers where id = p_transfer_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001', detail = 'Transfer not found';
  end if;
  perform private.assert_can_write(t.from_location_id);
  if t.status <> 'draft' then
    raise exception 'BAD_STATUS' using errcode = 'P0001', detail = format('Transfer is %s', t.status);
  end if;

  for r in select product_id, sum(qty) qty from public.transfer_items where transfer_id = t.id group by product_id loop
    insert into public.stock_movements (product_id, location_id, type, qty, ref_type, ref_id)
    values (r.product_id, t.from_location_id, 'transfer_out', -r.qty, 'transfer', t.id);
  end loop;

  update public.transfers set status = 'in_transit', shipped_at = now(), shipped_by = auth.uid() where id = t.id;
end $$;

create or replace function public.create_transfer(
  p_from_location_id uuid, p_to_location_id uuid, p_items jsonb,
  p_note text default null, p_ship boolean default true
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  r record;
begin
  perform private.assert_can_write(p_from_location_id);
  if p_to_location_id is null or not exists (select 1 from public.locations where id = p_to_location_id and is_active) then
    raise exception 'NOT_FOUND' using errcode = 'P0001', detail = 'Destination not found';
  end if;
  if p_from_location_id = p_to_location_id then
    raise exception 'INVALID_INPUT' using errcode = 'P0001', detail = 'From and To must differ';
  end if;

  insert into public.transfers (from_location_id, to_location_id, note)
  values (p_from_location_id, p_to_location_id, private.clean_text(p_note))
  returning id into v_id;

  for r in select * from private.parse_items(p_items) loop
    insert into public.transfer_items (transfer_id, product_id, qty) values (v_id, r.product_id, r.qty);
  end loop;

  if coalesce(p_ship, true) then
    perform public.ship_transfer(v_id);
  end if;
  return v_id;
end $$;

create or replace function public.receive_transfer(p_transfer_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  t record;
  r record;
begin
  select * into t from public.transfers where id = p_transfer_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001', detail = 'Transfer not found';
  end if;
  perform private.assert_can_write(t.to_location_id);
  if t.status <> 'in_transit' then
    raise exception 'BAD_STATUS' using errcode = 'P0001', detail = format('Transfer is %s', t.status);
  end if;

  for r in select product_id, sum(qty) qty from public.transfer_items where transfer_id = t.id group by product_id loop
    insert into public.stock_movements (product_id, location_id, type, qty, ref_type, ref_id)
    values (r.product_id, t.to_location_id, 'transfer_in', r.qty, 'transfer', t.id);
  end loop;

  update public.transfers set status = 'received', received_at = now(), received_by = auth.uid() where id = t.id;
end $$;

-- Cancelling an in-transit transfer returns the goods to the source.
create or replace function public.cancel_transfer(p_transfer_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  t record;
  r record;
begin
  select * into t from public.transfers where id = p_transfer_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0001', detail = 'Transfer not found';
  end if;
  perform private.assert_can_write(t.from_location_id);
  if t.status not in ('draft', 'in_transit') then
    raise exception 'BAD_STATUS' using errcode = 'P0001', detail = format('Transfer is %s', t.status);
  end if;

  if t.status = 'in_transit' then
    for r in select product_id, sum(qty) qty from public.transfer_items where transfer_id = t.id group by product_id loop
      insert into public.stock_movements (product_id, location_id, type, qty, ref_type, ref_id, note)
      values (r.product_id, t.from_location_id, 'transfer_in', r.qty, 'transfer', t.id, 'Transfer cancelled');
    end loop;
  end if;

  update public.transfers set status = 'cancelled' where id = t.id;
end $$;

-- ── Production: Roll → Roofing ───────────────────────────────────────
create or replace function public.record_production(
  p_location_id uuid, p_input_product_id uuid, p_input_qty numeric,
  p_output_product_id uuid, p_output_qty numeric, p_note text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  perform private.assert_can_write(p_location_id);
  if coalesce(p_input_qty, 0) <= 0 or coalesce(p_output_qty, 0) <= 0 then
    raise exception 'INVALID_INPUT' using errcode = 'P0001', detail = 'Quantities must be more than 0';
  end if;
  if p_input_product_id = p_output_product_id then
    raise exception 'INVALID_INPUT' using errcode = 'P0001', detail = 'Input and output must differ';
  end if;
  if not exists (select 1 from public.products where id = p_input_product_id and is_active)
     or not exists (select 1 from public.products where id = p_output_product_id and is_active) then
    raise exception 'NOT_FOUND' using errcode = 'P0001', detail = 'Product not found or inactive';
  end if;

  insert into public.production_runs (location_id, input_product_id, input_qty, output_product_id, output_qty, note)
  values (p_location_id, p_input_product_id, p_input_qty, p_output_product_id, p_output_qty, private.clean_text(p_note))
  returning id into v_id;

  insert into public.stock_movements (product_id, location_id, type, qty, ref_type, ref_id)
  values (p_input_product_id, p_location_id, 'production_consume', -p_input_qty, 'production', v_id);
  insert into public.stock_movements (product_id, location_id, type, qty, ref_type, ref_id)
  values (p_output_product_id, p_location_id, 'production_output', p_output_qty, 'production', v_id);

  return v_id;
end $$;

-- ── Adjustment: set to physical count (reason required) ──────────────
create or replace function public.adjust_stock(
  p_location_id uuid, p_product_id uuid, p_counted_qty numeric, p_reason text
) returns numeric language plpgsql security definer set search_path = '' as $$
declare
  v_on_hand numeric;
  v_delta numeric;
begin
  perform private.assert_can_write(p_location_id);
  if private.clean_text(p_reason) is null then
    raise exception 'INVALID_INPUT' using errcode = 'P0001', detail = 'Reason is required';
  end if;
  if p_counted_qty is null or p_counted_qty < 0 then
    raise exception 'INVALID_INPUT' using errcode = 'P0001', detail = 'Count cannot be negative';
  end if;
  if not exists (select 1 from public.products where id = p_product_id) then
    raise exception 'NOT_FOUND' using errcode = 'P0001', detail = 'Product not found';
  end if;

  select on_hand into v_on_hand from public.stock_levels
   where product_id = p_product_id and location_id = p_location_id for update;
  v_delta := p_counted_qty - coalesce(v_on_hand, 0);

  if v_delta <> 0 then
    insert into public.stock_movements (product_id, location_id, type, qty, ref_type, note)
    values (p_product_id, p_location_id, 'adjust', v_delta, 'adjustment', private.clean_text(p_reason));
  end if;
  return v_delta;
end $$;

-- ── Grants: RPCs callable only by signed-in users ────────────────────
revoke all on function
  public.receive_stock(uuid, jsonb, text, text, text),
  public.create_order(uuid, text, jsonb, text, text, text, date, text),
  public.set_order_status(uuid, public.order_status, text),
  public.create_transfer(uuid, uuid, jsonb, text, boolean),
  public.ship_transfer(uuid),
  public.receive_transfer(uuid),
  public.cancel_transfer(uuid),
  public.record_production(uuid, uuid, numeric, uuid, numeric, text),
  public.adjust_stock(uuid, uuid, numeric, text)
from public, anon;

grant execute on function
  public.receive_stock(uuid, jsonb, text, text, text),
  public.create_order(uuid, text, jsonb, text, text, text, date, text),
  public.set_order_status(uuid, public.order_status, text),
  public.create_transfer(uuid, uuid, jsonb, text, boolean),
  public.ship_transfer(uuid),
  public.receive_transfer(uuid),
  public.cancel_transfer(uuid),
  public.record_production(uuid, uuid, numeric, uuid, numeric, text),
  public.adjust_stock(uuid, uuid, numeric, text)
to authenticated;

revoke all on all functions in schema private from public, anon;
grant execute on function
  private.user_role(), private.user_branch(), private.location_branch(uuid),
  private.can_read_location(uuid), private.can_write_location(uuid)
  to authenticated;

-- ── Realtime (Supabase only; skipped elsewhere) ──────────────────────
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table
      public.stock_levels, public.stock_movements, public.orders, public.transfers, public.products;
  end if;
end $$;
