-- Shop, phase 1: digital products sold through the same PayPal sandbox flow as commissions.
-- Products and their cover art are public. The files themselves live in the private
-- `shop-files` bucket: a signed-in buyer can read only the files of products they hold
-- a paid order for, and only the admin can upload or remove them.
--
-- The PayPal functions below mirror 0030 + 0031 for shop orders, with the same holds:
-- a capture marks an order paid only when the amount, the currency and the payee all match.
-- Safe to run again.

-- ---------- catalog ----------

create table if not exists public.shop_products (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title text not null check (length(trim(title)) > 0),
  summary text not null default '',
  description text not null default '',
  cover_url text,
  -- What the buyer gets, shown on the product page: "PDF, 84 pages", "ZIP, 12 brushes".
  format_note text not null default '',
  price numeric(10, 2) not null check (price > 0),
  currency text not null default 'USD' check (currency = 'USD'),
  kind text not null default 'digital' check (kind = 'digital'),
  status text not null default 'draft' check (status in ('draft', 'published')),
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.shop_product_files (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.shop_products (id) on delete cascade,
  -- Object name in the `shop-files` bucket: <product id>/<file>
  storage_path text not null unique,
  file_name text not null check (length(trim(file_name)) > 0),
  size_bytes bigint not null default 0 check (size_bytes >= 0),
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  check (split_part(storage_path, '/', 1) = product_id::text)
);

create index if not exists shop_product_files_product_idx on public.shop_product_files (product_id);

-- ---------- orders ----------

create table if not exists public.shop_orders (
  id uuid primary key default gen_random_uuid(),
  ref bigint generated always as identity (start with 5001) unique,
  client_id uuid not null,
  contact_email text not null default '',
  -- awaiting_payment: created, PayPal not settled. paid: files unlocked. refunded: files locked again.
  status text not null default 'awaiting_payment' check (status in ('awaiting_payment', 'paid', 'refunded', 'cancelled')),
  total numeric(10, 2) not null check (total > 0),
  currency text not null default 'USD' check (currency = 'USD'),
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

create index if not exists shop_orders_client_idx on public.shop_orders (client_id, status);

create table if not exists public.shop_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.shop_orders (id) on delete cascade,
  product_id uuid not null references public.shop_products (id) on delete restrict,
  -- Copied at purchase, so a later rename or price change does not rewrite the receipt.
  title text not null,
  unit_price numeric(10, 2) not null check (unit_price > 0)
);

create index if not exists shop_order_items_order_idx on public.shop_order_items (order_id);
create index if not exists shop_order_items_product_idx on public.shop_order_items (product_id);

-- One row per download, so abuse (a link passed around an account) is visible to the admin.
create table if not exists public.shop_downloads (
  id bigint generated always as identity primary key,
  file_id uuid not null references public.shop_product_files (id) on delete cascade,
  client_id uuid not null,
  created_at timestamptz not null default now()
);

create index if not exists shop_downloads_file_idx on public.shop_downloads (file_id, client_id);

alter table public.shop_products enable row level security;
alter table public.shop_product_files enable row level security;
alter table public.shop_orders enable row level security;
alter table public.shop_order_items enable row level security;
alter table public.shop_downloads enable row level security;

-- ---------- ownership ----------

/** True when the signed-in user holds a paid order for this product. */
create or replace function public.owns_shop_product(p_product_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from shop_order_items i
    join shop_orders o on o.id = i.order_id
    where i.product_id = p_product_id
      and o.client_id = auth.uid()
      and o.status = 'paid'
  );
$$;

/** True when the signed-in user may read this object in the `shop-files` bucket. */
create or replace function public.owns_shop_object(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from shop_product_files f
    where f.storage_path = p_name
      and public.owns_shop_product(f.product_id)
  );
$$;

-- ---------- row level security ----------

-- A buyer keeps seeing what they paid for, even after it is taken off sale.
drop policy if exists "shop products public read" on shop_products;
create policy "shop products public read" on shop_products
  for select using (status = 'published' or public.is_admin() or public.owns_shop_product(id));

drop policy if exists "shop products admin write" on shop_products;
create policy "shop products admin write" on shop_products
  for all using (public.is_admin()) with check (public.is_admin());

-- File names and sizes are listed only to the people who bought them.
drop policy if exists "shop files owner read" on shop_product_files;
create policy "shop files owner read" on shop_product_files
  for select using (public.is_admin() or public.owns_shop_product(product_id));

drop policy if exists "shop files admin write" on shop_product_files;
create policy "shop files admin write" on shop_product_files
  for all using (public.is_admin()) with check (public.is_admin());

-- Orders are created by create_shop_order and settled by the service role, never written by clients.
drop policy if exists "shop orders read own" on shop_orders;
create policy "shop orders read own" on shop_orders
  for select using (client_id = auth.uid() or public.is_admin());

drop policy if exists "shop orders admin write" on shop_orders;
create policy "shop orders admin write" on shop_orders
  for update using (public.is_admin()) with check (public.is_admin());

drop policy if exists "shop order items read own" on shop_order_items;
create policy "shop order items read own" on shop_order_items
  for select using (
    public.is_admin()
    or exists (select 1 from shop_orders o where o.id = order_id and o.client_id = auth.uid())
  );

drop policy if exists "shop downloads read" on shop_downloads;
create policy "shop downloads read" on shop_downloads
  for select using (client_id = auth.uid() or public.is_admin());

drop policy if exists "shop downloads insert own" on shop_downloads;
create policy "shop downloads insert own" on shop_downloads
  for insert with check (
    client_id = auth.uid()
    and exists (select 1 from shop_product_files f where f.id = file_id and public.owns_shop_product(f.product_id))
  );

-- ---------- order creation ----------

/*
  Starts (or reuses) an unpaid order for one product, priced from the catalog.
  The client never sends a price. Raises already_owned when the buyer has it.
*/
create or replace function public.create_shop_order(p_product_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  product shop_products;
  existing shop_orders;
  checkout_row record;
  new_id uuid;
  email text;
begin
  if uid is null then
    raise exception 'not_signed_in';
  end if;

  select * into product from shop_products where id = p_product_id and status = 'published';
  if not found then
    raise exception 'product_not_found';
  end if;

  if public.owns_shop_product(product.id) then
    raise exception 'already_owned';
  end if;

  -- Reuse an open order for the same product, so retrying checkout does not pile up orders.
  for existing in
    select o.*
    from shop_orders o
    join shop_order_items i on i.order_id = o.id
    where o.client_id = uid
      and o.status = 'awaiting_payment'
      and i.product_id = product.id
      and (select count(*) from shop_order_items x where x.order_id = o.id) = 1
    order by o.created_at desc
    for update of o
  loop
    select c.amount, c.capture_pending, c.capture_disposition, c.capture_id
      into checkout_row
      from shop_paypal_checkouts c
      where c.shop_order_id = existing.id;
    if not found then
      if existing.total <> product.price then
        update shop_orders set total = product.price where id = existing.id;
        update shop_order_items set unit_price = product.price, title = product.title where order_id = existing.id;
      end if;
      return existing.id;
    end if;
    -- A PayPal order is already reserved: reuse it only at the same price and before any capture.
    if checkout_row.amount = product.price
       and checkout_row.capture_pending = false
       and checkout_row.capture_disposition = 'open'
       and checkout_row.capture_id is null then
      return existing.id;
    end if;
    -- A capture is in flight on this order: do not open a second one beside it.
    if checkout_row.capture_pending or checkout_row.capture_disposition <> 'open' or checkout_row.capture_id is not null then
      raise exception 'capture_in_progress';
    end if;
    -- Price changed since the PayPal order was made: retire it and start fresh.
    update shop_orders set status = 'cancelled' where id = existing.id;
  end loop;

  begin
    execute 'select email from auth.users where id = $1' into email using uid;
  exception when others then
    email := null;
  end;

  insert into shop_orders (client_id, contact_email, total, currency)
  values (uid, coalesce(email, ''), product.price, 'USD')
  returning id into new_id;

  insert into shop_order_items (order_id, product_id, title, unit_price)
  values (new_id, product.id, product.title, product.price);

  return new_id;
end;
$$;

-- ---------- PayPal binding (mirrors 0030 + 0031) ----------

create table if not exists public.shop_paypal_checkouts (
  shop_order_id uuid primary key references public.shop_orders (id) on delete restrict,
  order_id text unique,
  capture_id text unique,
  capture_pending boolean not null default false,
  capture_disposition text not null default 'open' check (capture_disposition in ('open', 'uncertain', 'held', 'matched')),
  provider_evidence text,
  expected_merchant text,
  merchant_proven boolean not null default false,
  amount numeric(10, 2) not null check (amount > 0),
  currency text not null check (currency = 'USD'),
  created_at timestamptz not null default now(),
  captured_at timestamptz
);

alter table public.shop_paypal_checkouts enable row level security;

create or replace function public.reserve_shop_paypal_order(
  p_shop_order_id uuid,
  p_amount text,
  p_currency text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  ord shop_orders;
  existing shop_paypal_checkouts;
  amount numeric;
begin
  if p_currency is distinct from 'USD' then
    raise exception 'amount_mismatch';
  end if;
  begin
    amount := trim(p_amount)::numeric;
  exception when others then
    raise exception 'amount_mismatch';
  end;
  if amount is null or amount <= 0 then
    raise exception 'missing_price';
  end if;

  select * into ord from shop_orders where id = p_shop_order_id for update;
  if not found then
    raise exception 'request_not_found';
  end if;
  if ord.status <> 'awaiting_payment' then
    raise exception 'not_payable';
  end if;
  if ord.currency is distinct from 'USD' or ord.total is null or ord.total <= 0 or ord.total <> amount then
    raise exception 'amount_mismatch';
  end if;

  select * into existing from shop_paypal_checkouts where shop_order_id = p_shop_order_id for update;
  if found then
    if existing.capture_id is not null or existing.amount <> amount or existing.currency <> 'USD' then
      raise exception 'not_payable';
    end if;
    if existing.order_id is not null then
      return 'reuse:' || existing.order_id;
    end if;
    return 'create';
  end if;

  insert into shop_paypal_checkouts (shop_order_id, amount, currency)
  values (p_shop_order_id, amount, 'USD');
  return 'create';
end;
$$;

create or replace function public.attach_shop_paypal_order(
  p_shop_order_id uuid,
  p_order_id text,
  p_amount text,
  p_currency text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  existing shop_paypal_checkouts;
  amount numeric;
begin
  if p_order_id is null or length(trim(p_order_id)) = 0 then
    raise exception 'invalid_order';
  end if;
  if p_currency is distinct from 'USD' then
    raise exception 'amount_mismatch';
  end if;
  begin
    amount := trim(p_amount)::numeric;
  exception when others then
    raise exception 'amount_mismatch';
  end;

  perform 1 from shop_orders where id = p_shop_order_id for update;
  if not found then
    raise exception 'request_not_found';
  end if;
  select * into existing from shop_paypal_checkouts where shop_order_id = p_shop_order_id for update;
  if not found then
    raise exception 'request_not_found';
  end if;
  if existing.amount <> amount or existing.currency <> 'USD' then
    raise exception 'amount_mismatch';
  end if;
  if existing.order_id is not null then
    return existing.order_id;
  end if;

  update shop_paypal_checkouts
  set order_id = trim(p_order_id)
  where shop_order_id = p_shop_order_id and order_id is null;
  if not found then
    select order_id into existing.order_id from shop_paypal_checkouts where shop_order_id = p_shop_order_id;
    if existing.order_id is not null then
      return existing.order_id;
    end if;
    raise exception 'not_payable';
  end if;
  return trim(p_order_id);
exception
  when unique_violation then
    select order_id into existing.order_id from shop_paypal_checkouts where shop_order_id = p_shop_order_id;
    if existing.order_id is not null then
      return existing.order_id;
    end if;
    raise exception 'not_payable';
end;
$$;

create or replace function public.begin_shop_paypal_capture(p_order_id text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  checkout shop_paypal_checkouts;
  ord shop_orders;
begin
  if p_order_id is null or length(trim(p_order_id)) = 0 then
    raise exception 'order_not_found';
  end if;

  select shop_order_id into ord.id from shop_paypal_checkouts where order_id = trim(p_order_id);
  if not found then
    raise exception 'order_not_found';
  end if;
  select * into ord from shop_orders where id = ord.id for update;
  if not found then
    raise exception 'not_payable';
  end if;
  select * into checkout from shop_paypal_checkouts where shop_order_id = ord.id for update;
  if not found or checkout.order_id is distinct from trim(p_order_id) then
    raise exception 'order_not_found';
  end if;

  if checkout.capture_disposition = 'matched' then
    return 'done';
  end if;
  if checkout.capture_disposition in ('held', 'uncertain') or checkout.capture_pending then
    return 'pending';
  end if;
  if ord.status <> 'awaiting_payment' then
    raise exception 'not_payable';
  end if;

  update shop_paypal_checkouts
  set capture_pending = true
  where order_id = checkout.order_id and capture_id is null and capture_pending = false;
  if not found then
    return 'pending';
  end if;
  return 'ready';
end;
$$;

create or replace function public.release_shop_paypal_capture(p_order_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- A stored capture id or a held result is not a proven non-charge.
  update shop_paypal_checkouts
  set capture_pending = false
  where order_id = trim(p_order_id)
    and capture_id is null
    and provider_evidence is null
    and capture_disposition = 'open';
end;
$$;

create or replace function public.hold_shop_paypal_capture(
  p_order_id text,
  p_capture_id text,
  p_evidence text,
  p_kind text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  ord shop_orders;
  checkout shop_paypal_checkouts;
  kind text;
  note text;
begin
  if p_kind = 'held' then
    kind := 'held';
  else
    kind := 'uncertain';
  end if;
  note := coalesce(nullif(trim(p_evidence), ''), 'uncertain');

  select shop_order_id into ord.id from shop_paypal_checkouts where order_id = trim(p_order_id);
  if not found then
    raise exception 'order_not_found';
  end if;
  select * into ord from shop_orders where id = ord.id for update;
  if not found then
    raise exception 'not_payable';
  end if;
  select * into checkout from shop_paypal_checkouts where shop_order_id = ord.id for update;
  if not found then
    raise exception 'order_not_found';
  end if;
  if checkout.capture_disposition = 'matched' then
    return 'matched';
  end if;

  update shop_paypal_checkouts
  set capture_pending = true,
      capture_disposition = case
        when capture_disposition = 'held' then 'held'
        when kind = 'held' then 'held'
        else 'uncertain'
      end,
      provider_evidence = left(coalesce(provider_evidence || ' | ', '') || note, 2000),
      capture_id = case
        when capture_id is not null then capture_id
        when p_capture_id is null or length(trim(p_capture_id)) = 0 then capture_id
        else trim(p_capture_id)
      end
  where shop_order_id = checkout.shop_order_id;
  return case when checkout.capture_disposition = 'held' or kind = 'held' then 'held' else 'uncertain' end;
end;
$$;

create or replace function public.complete_shop_paypal_capture(
  p_order_id text,
  p_capture_id text,
  p_amount text,
  p_currency text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  checkout shop_paypal_checkouts;
  ord shop_orders;
  amount numeric;
begin
  if p_capture_id is null or length(trim(p_capture_id)) = 0 or p_order_id is null or length(trim(p_order_id)) = 0 then
    raise exception 'invalid_capture';
  end if;
  begin
    amount := trim(p_amount)::numeric;
  exception when others then
    raise exception 'amount_mismatch';
  end;

  select shop_order_id into ord.id from shop_paypal_checkouts where order_id = trim(p_order_id);
  if not found then
    raise exception 'order_not_found';
  end if;
  select * into ord from shop_orders where id = ord.id for update;
  if not found then
    raise exception 'not_payable';
  end if;
  select * into checkout from shop_paypal_checkouts where shop_order_id = ord.id for update;
  if not found then
    raise exception 'order_not_found';
  end if;

  if checkout.capture_disposition = 'matched' then
    if checkout.capture_id = trim(p_capture_id) then
      return 'duplicate';
    end if;
    raise exception 'capture_mismatch';
  end if;
  -- A safety hold is not cleared by a later amount match.
  if checkout.capture_disposition = 'held' then
    return 'held';
  end if;
  -- A capture is not paid until the payee has been proven, including when no merchant was stored.
  if checkout.merchant_proven is not true then
    return 'held';
  end if;

  if p_currency is distinct from 'USD'
     or amount is null
     or amount <= 0
     or checkout.currency is distinct from 'USD'
     or checkout.amount <> amount
     or ord.currency is distinct from 'USD'
     or ord.total is null
     or ord.total <> amount
     or ord.status <> 'awaiting_payment' then
    update shop_paypal_checkouts
    set capture_pending = true,
        capture_disposition = 'held',
        capture_id = coalesce(capture_id, trim(p_capture_id)),
        provider_evidence = left(coalesce(provider_evidence || ' | ', '') || coalesce(p_currency, '?') || ' ' || coalesce(p_amount, ''), 2000)
    where shop_order_id = checkout.shop_order_id and capture_disposition is distinct from 'matched';
    return 'held';
  end if;

  if checkout.capture_id is not null and checkout.capture_id <> trim(p_capture_id) then
    raise exception 'capture_mismatch';
  end if;

  update shop_paypal_checkouts
  set capture_id = trim(p_capture_id),
      captured_at = coalesce(captured_at, now()),
      capture_pending = false,
      capture_disposition = 'matched'
  where shop_order_id = checkout.shop_order_id;

  update shop_orders
  set status = 'paid', paid_at = coalesce(paid_at, now())
  where id = ord.id and status = 'awaiting_payment';

  return 'completed';
end;
$$;

create or replace function public.note_shop_paypal_merchant(p_order_id text, p_merchant text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  ord shop_orders;
  checkout shop_paypal_checkouts;
begin
  if p_merchant is null or length(trim(p_merchant)) = 0 then
    return;
  end if;
  select shop_order_id into ord.id from shop_paypal_checkouts where order_id = trim(p_order_id);
  if not found then
    raise exception 'order_not_found';
  end if;
  select * into ord from shop_orders where id = ord.id for update;
  if not found then
    raise exception 'not_payable';
  end if;
  select * into checkout from shop_paypal_checkouts where shop_order_id = ord.id for update;
  if not found then
    raise exception 'order_not_found';
  end if;
  update shop_paypal_checkouts
  set expected_merchant = trim(p_merchant)
  where shop_order_id = checkout.shop_order_id and expected_merchant is null;
end;
$$;

create or replace function public.prove_shop_paypal_merchant(p_order_id text, p_merchant text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  ord shop_orders;
  checkout shop_paypal_checkouts;
begin
  select shop_order_id into ord.id from shop_paypal_checkouts where order_id = trim(p_order_id);
  if not found then
    raise exception 'order_not_found';
  end if;
  select * into ord from shop_orders where id = ord.id for update;
  if not found then
    raise exception 'not_payable';
  end if;
  select * into checkout from shop_paypal_checkouts where shop_order_id = ord.id for update;
  if not found then
    raise exception 'order_not_found';
  end if;
  if checkout.expected_merchant is null then
    return 'unconfigured';
  end if;
  if p_merchant is not null and trim(p_merchant) = checkout.expected_merchant then
    update shop_paypal_checkouts set merchant_proven = true where shop_order_id = checkout.shop_order_id;
    return 'proven';
  end if;
  return 'rejected';
end;
$$;

/*
  Order status moves only along: awaiting_payment -> paid (by a matched capture),
  awaiting_payment -> cancelled, paid -> refunded (by the admin, after refunding in PayPal).
  Nothing moves while a capture is in flight or held.
*/
create or replace function public.guard_shop_order_status()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  checkout shop_paypal_checkouts;
begin
  if new.client_id is distinct from old.client_id or new.ref is distinct from old.ref then
    raise exception 'order_locked';
  end if;
  if new.total is distinct from old.total and old.status <> 'awaiting_payment' then
    raise exception 'order_locked';
  end if;
  if new.status is not distinct from old.status then
    return new;
  end if;
  select * into checkout from shop_paypal_checkouts where shop_order_id = old.id for update;
  if found and (checkout.capture_pending or checkout.capture_disposition in ('held', 'uncertain')) then
    raise exception 'capture_in_progress';
  end if;
  if old.status = 'awaiting_payment' and new.status = 'paid' then
    if not found or checkout.capture_disposition <> 'matched' then
      raise exception 'not_payable';
    end if;
    return new;
  end if;
  if old.status = 'awaiting_payment' and new.status = 'cancelled' then
    if found and checkout.capture_disposition = 'matched' then
      raise exception 'capture_recorded';
    end if;
    return new;
  end if;
  if old.status = 'paid' and new.status = 'refunded' then
    return new;
  end if;
  raise exception 'not_payable';
end;
$$;

drop trigger if exists shop_orders_status_guard on shop_orders;
create trigger shop_orders_status_guard
  before update on shop_orders
  for each row execute function public.guard_shop_order_status();

-- ---------- private file bucket ----------
-- Layout: <product id>/<file>. No size cap here: the project-wide upload limit applies.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('shop-files', 'shop-files', false, null, null)
on conflict (id) do update set public = false;

drop policy if exists "shop files read owner or admin" on storage.objects;
create policy "shop files read owner or admin" on storage.objects
  for select using (
    bucket_id = 'shop-files'
    and (public.is_admin() or public.owns_shop_object(name))
  );

drop policy if exists "shop files admin upload" on storage.objects;
create policy "shop files admin upload" on storage.objects
  for insert with check (bucket_id = 'shop-files' and public.is_admin());

drop policy if exists "shop files admin update" on storage.objects;
create policy "shop files admin update" on storage.objects
  for update using (bucket_id = 'shop-files' and public.is_admin());

drop policy if exists "shop files admin delete" on storage.objects;
create policy "shop files admin delete" on storage.objects
  for delete using (bucket_id = 'shop-files' and public.is_admin());

-- ---------- grants ----------

revoke all on function public.create_shop_order(uuid) from public;
revoke all on function public.owns_shop_product(uuid) from public;
revoke all on function public.owns_shop_object(text) from public;
revoke all on function public.reserve_shop_paypal_order(uuid, text, text) from public;
revoke all on function public.attach_shop_paypal_order(uuid, text, text, text) from public;
revoke all on function public.begin_shop_paypal_capture(text) from public;
revoke all on function public.release_shop_paypal_capture(text) from public;
revoke all on function public.hold_shop_paypal_capture(text, text, text, text) from public;
revoke all on function public.complete_shop_paypal_capture(text, text, text, text) from public;
revoke all on function public.note_shop_paypal_merchant(text, text) from public;
revoke all on function public.prove_shop_paypal_merchant(text, text) from public;
revoke all on function public.guard_shop_order_status() from public;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.create_shop_order(uuid) from anon;
    grant execute on function public.owns_shop_product(uuid) to anon;
    grant execute on function public.owns_shop_object(text) to anon;
    revoke all on function public.reserve_shop_paypal_order(uuid, text, text) from anon;
    revoke all on function public.attach_shop_paypal_order(uuid, text, text, text) from anon;
    revoke all on function public.begin_shop_paypal_capture(text) from anon;
    revoke all on function public.release_shop_paypal_capture(text) from anon;
    revoke all on function public.hold_shop_paypal_capture(text, text, text, text) from anon;
    revoke all on function public.complete_shop_paypal_capture(text, text, text, text) from anon;
    revoke all on function public.note_shop_paypal_merchant(text, text) from anon;
    revoke all on function public.prove_shop_paypal_merchant(text, text) from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function public.create_shop_order(uuid) to authenticated;
    grant execute on function public.owns_shop_product(uuid) to authenticated;
    grant execute on function public.owns_shop_object(text) to authenticated;
    revoke all on function public.reserve_shop_paypal_order(uuid, text, text) from authenticated;
    revoke all on function public.attach_shop_paypal_order(uuid, text, text, text) from authenticated;
    revoke all on function public.begin_shop_paypal_capture(text) from authenticated;
    revoke all on function public.release_shop_paypal_capture(text) from authenticated;
    revoke all on function public.hold_shop_paypal_capture(text, text, text, text) from authenticated;
    revoke all on function public.complete_shop_paypal_capture(text, text, text, text) from authenticated;
    revoke all on function public.note_shop_paypal_merchant(text, text) from authenticated;
    revoke all on function public.prove_shop_paypal_merchant(text, text) from authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.owns_shop_product(uuid) to service_role;
    grant execute on function public.reserve_shop_paypal_order(uuid, text, text) to service_role;
    grant execute on function public.attach_shop_paypal_order(uuid, text, text, text) to service_role;
    grant execute on function public.begin_shop_paypal_capture(text) to service_role;
    grant execute on function public.release_shop_paypal_capture(text) to service_role;
    grant execute on function public.hold_shop_paypal_capture(text, text, text, text) to service_role;
    grant execute on function public.complete_shop_paypal_capture(text, text, text, text) to service_role;
    grant execute on function public.note_shop_paypal_merchant(text, text) to service_role;
    grant execute on function public.prove_shop_paypal_merchant(text, text) to service_role;
  end if;
end $$;
