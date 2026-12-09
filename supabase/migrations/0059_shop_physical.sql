-- Shop, phase 2: physical products, a cart, and shipping by zone and weight.
-- Apply after 0058. Safe to run again.
--
-- Prices and shipping are always worked out here, never trusted from the browser:
-- create_shop_cart_order prices the cart from the catalog and the shipping table,
-- then the same PayPal capture rules from 0058 settle it.

-- ---------- products: digital or physical ----------

alter table public.shop_products drop constraint if exists shop_products_kind_check;
alter table public.shop_products add constraint shop_products_kind_check check (kind in ('digital', 'physical'));

alter table public.shop_products add column if not exists weight_grams int not null default 0 check (weight_grams >= 0);
-- null: unlimited (print on demand, or you just don't track it).
alter table public.shop_products add column if not exists stock int check (stock is null or stock >= 0);
-- What goes on the customs form for parcels leaving Indonesia: "Art print on paper".
alter table public.shop_products add column if not exists customs_description text not null default '';

alter table public.shop_products drop constraint if exists shop_products_physical_weight;
alter table public.shop_products add constraint shop_products_physical_weight check (kind = 'digital' or weight_grams > 0);

-- ---------- shipping table ----------

create table if not exists public.shop_shipping_zones (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  -- ISO 3166-1 alpha-2 codes, upper case: {ID} or {SG,MY,TH}.
  countries text[] not null default '{}',
  -- The zone for every country no other zone lists.
  is_default boolean not null default false,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create unique index if not exists shop_shipping_zones_one_default on public.shop_shipping_zones (is_default) where is_default;

create table if not exists public.shop_shipping_methods (
  id uuid primary key default gen_random_uuid(),
  zone_id uuid not null references public.shop_shipping_zones (id) on delete cascade,
  carrier text not null default 'other' check (carrier in ('jnt', 'paxel', 'pos', 'other')),
  -- What the buyer sees: "J&T Express Reguler", "Pos Indonesia EMS".
  name text not null check (length(trim(name)) > 0),
  estimate text not null default '',
  -- Price = first_price for the first first_grams, plus step_price for every
  -- step_grams (or part of it) above that. The usual courier tariff shape.
  first_grams int not null default 1000 check (first_grams > 0),
  first_price numeric(10, 2) not null default 0 check (first_price >= 0),
  step_grams int not null default 1000 check (step_grams > 0),
  step_price numeric(10, 2) not null default 0 check (step_price >= 0),
  -- Heavier carts don't see this method. null: no limit.
  max_grams int check (max_grams is null or max_grams > 0),
  tracked boolean not null default true,
  active boolean not null default false,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists shop_shipping_methods_zone_idx on public.shop_shipping_methods (zone_id);

alter table public.shop_shipping_zones enable row level security;
alter table public.shop_shipping_methods enable row level security;

drop policy if exists "shipping zones public read" on shop_shipping_zones;
create policy "shipping zones public read" on shop_shipping_zones for select using (true);
drop policy if exists "shipping zones admin write" on shop_shipping_zones;
create policy "shipping zones admin write" on shop_shipping_zones for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "shipping methods public read" on shop_shipping_methods;
create policy "shipping methods public read" on shop_shipping_methods for select using (active or public.is_admin());
drop policy if exists "shipping methods admin write" on shop_shipping_methods;
create policy "shipping methods admin write" on shop_shipping_methods for all using (public.is_admin()) with check (public.is_admin());

-- Starting zones and couriers. Every method starts inactive at $0: set real prices, then switch it on.
do $$
declare
  domestic uuid;
  sea uuid;
  asia uuid;
  west uuid;
  world uuid;
begin
  if exists (select 1 from shop_shipping_zones) then
    return;
  end if;
  insert into shop_shipping_zones (name, countries, sort_order) values ('Indonesia', '{ID}', 0) returning id into domestic;
  insert into shop_shipping_zones (name, countries, sort_order)
    values ('Southeast Asia', '{SG,MY,TH,PH,VN,BN,KH,LA,MM,TL}', 1) returning id into sea;
  insert into shop_shipping_zones (name, countries, sort_order)
    values ('East Asia and Oceania', '{JP,KR,CN,HK,TW,MO,AU,NZ}', 2) returning id into asia;
  insert into shop_shipping_zones (name, countries, sort_order)
    values ('North America and Europe', '{US,CA,GB,IE,FR,DE,NL,BE,LU,ES,PT,IT,AT,CH,DK,SE,NO,FI,IS,PL,CZ,SK,HU,SI,HR,RO,BG,GR,CY,MT,EE,LV,LT}', 3)
    returning id into west;
  insert into shop_shipping_zones (name, countries, is_default, sort_order) values ('Rest of the world', '{}', true, 4) returning id into world;

  insert into shop_shipping_methods (zone_id, carrier, name, estimate, sort_order) values
    (domestic, 'jnt', 'J&T Express', '2–4 days', 0),
    (domestic, 'paxel', 'Paxel', '1–2 days, selected cities', 1),
    (domestic, 'pos', 'Pos Indonesia', '2–5 days', 2),
    (sea, 'pos', 'Pos Indonesia (international)', '7–14 days', 0),
    (asia, 'pos', 'Pos Indonesia (international)', '7–21 days', 0),
    (west, 'pos', 'Pos Indonesia (international)', '10–30 days', 0),
    (world, 'pos', 'Pos Indonesia (international)', '14–30 days', 0);
end $$;

-- ---------- orders: quantities, address, shipping, fulfilment ----------

alter table public.shop_order_items add column if not exists quantity int not null default 1 check (quantity between 1 and 99);
alter table public.shop_order_items add column if not exists kind text not null default 'digital' check (kind in ('digital', 'physical'));

alter table public.shop_orders add column if not exists subtotal numeric(10, 2);
alter table public.shop_orders add column if not exists shipping_amount numeric(10, 2) not null default 0 check (shipping_amount >= 0);
alter table public.shop_orders add column if not exists shipping_method_id uuid references public.shop_shipping_methods (id) on delete set null;
-- Copied at purchase: "J&T Express · 2–4 days".
alter table public.shop_orders add column if not exists shipping_label text not null default '';
alter table public.shop_orders add column if not exists shipping_country text;
-- { name, phone, line1, line2, city, region, postal_code, country }
alter table public.shop_orders add column if not exists shipping_address jsonb;
-- null for digital-only orders.
alter table public.shop_orders add column if not exists fulfillment_status text check (fulfillment_status in ('unfulfilled', 'shipped', 'delivered'));
alter table public.shop_orders add column if not exists tracking_carrier text not null default '';
alter table public.shop_orders add column if not exists tracking_number text not null default '';
alter table public.shop_orders add column if not exists tracking_url text not null default '';
alter table public.shop_orders add column if not exists shipped_at timestamptz;

update public.shop_orders set subtotal = total where subtotal is null;

-- ---------- pricing ----------

/** The zone that ships to this country: the one listing it, else the default zone. */
create or replace function public.shop_zone_for(p_country text)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id from shop_shipping_zones
  where upper(trim(p_country)) = any(countries)
     or (is_default and not exists (select 1 from shop_shipping_zones z where upper(trim(p_country)) = any(z.countries)))
  order by is_default, sort_order
  limit 1;
$$;

create or replace function public.shop_method_price(m shop_shipping_methods, p_grams int)
returns numeric
language sql
immutable
as $$
  select m.first_price
    + case when p_grams > m.first_grams then ceil((p_grams - m.first_grams)::numeric / m.step_grams) * m.step_price else 0 end;
$$;

/*
  Reads a cart [{ "product_id": "...", "quantity": 2 }, ...] into one line per
  product, with catalog prices. Raises invalid_cart, product_not_found,
  out_of_stock. Digital lines are always quantity 1.
*/
create or replace function public.shop_cart_lines(p_items jsonb)
returns table (product_id uuid, title text, kind text, unit_price numeric, quantity int, weight_grams int, stock int)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  line record;
  n int;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'invalid_cart';
  end if;
  n := jsonb_array_length(p_items);
  if n = 0 or n > 30 then
    raise exception 'invalid_cart';
  end if;

  for line in
    select (e->>'product_id')::uuid as pid, sum(greatest(1, coalesce((e->>'quantity')::int, 1)))::int as qty
    from jsonb_array_elements(p_items) e
    group by 1
  loop
    select p.id, p.title, p.kind, p.price, p.weight_grams, p.stock
      into product_id, title, kind, unit_price, weight_grams, stock
      from shop_products p where p.id = line.pid and p.status = 'published';
    if not found then
      raise exception 'product_not_found';
    end if;
    if kind = 'digital' then
      quantity := 1;
    else
      if line.qty > 10 then
        raise exception 'invalid_cart';
      end if;
      quantity := line.qty;
      if stock is not null and stock < quantity then
        raise exception 'out_of_stock';
      end if;
    end if;
    return next;
  end loop;
exception
  when invalid_text_representation then
    raise exception 'invalid_cart';
end;
$$;

/** Shipping choices for a cart going to a country, cheapest first. Empty for a digital-only cart. */
create or replace function public.shop_shipping_quote(p_items jsonb, p_country text)
returns table (method_id uuid, carrier text, name text, estimate text, tracked boolean, price numeric, weight_grams int)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  grams int;
  zone uuid;
begin
  select coalesce(sum(l.weight_grams * l.quantity) filter (where l.kind = 'physical'), 0)::int into grams from shop_cart_lines(p_items) l;
  if grams = 0 then
    return;
  end if;
  zone := shop_zone_for(p_country);
  if zone is null then
    return;
  end if;
  return query
    select m.id, m.carrier, m.name, m.estimate, m.tracked, shop_method_price(m, grams), grams
    from shop_shipping_methods m
    where m.zone_id = zone and m.active and (m.max_grams is null or grams <= m.max_grams)
    order by shop_method_price(m, grams), m.sort_order;
end;
$$;

-- ---------- cart order ----------

/*
  Turns the buyer's cart into one unpaid order: catalog prices, shipping from
  the table, the address checked. Earlier unpaid orders of this buyer that
  PayPal has not started charging are cancelled, so only the newest cart can be paid.
*/
create or replace function public.create_shop_cart_order(
  p_items jsonb,
  p_country text,
  p_method_id uuid,
  p_address jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  lines record;
  has_physical boolean := false;
  sub numeric := 0;
  ship numeric := 0;
  label text := '';
  country text := upper(trim(coalesce(p_country, '')));
  address jsonb;
  quote record;
  stale record;
  new_id uuid;
  email text;
begin
  if uid is null then
    raise exception 'not_signed_in';
  end if;

  for lines in select * from shop_cart_lines(p_items) loop
    if lines.kind = 'digital' and public.owns_shop_product(lines.product_id) then
      raise exception 'already_owned';
    end if;
    if lines.kind = 'physical' then
      has_physical := true;
    end if;
    sub := sub + lines.unit_price * lines.quantity;
  end loop;

  if has_physical then
    if country !~ '^[A-Z]{2}$' or p_address is null or jsonb_typeof(p_address) <> 'object' then
      raise exception 'address_required';
    end if;
    address := jsonb_build_object(
      'name', left(trim(coalesce(p_address->>'name', '')), 120),
      'phone', left(trim(coalesce(p_address->>'phone', '')), 40),
      'line1', left(trim(coalesce(p_address->>'line1', '')), 200),
      'line2', left(trim(coalesce(p_address->>'line2', '')), 200),
      'city', left(trim(coalesce(p_address->>'city', '')), 120),
      'region', left(trim(coalesce(p_address->>'region', '')), 120),
      'postal_code', left(trim(coalesce(p_address->>'postal_code', '')), 20),
      'country', country
    );
    if address->>'name' = '' or address->>'line1' = '' or address->>'city' = '' or address->>'phone' = '' then
      raise exception 'address_required';
    end if;
    select * into quote from shop_shipping_quote(p_items, country) q where q.method_id = p_method_id;
    if not found then
      raise exception 'shipping_unavailable';
    end if;
    ship := quote.price;
    label := quote.name || case when quote.estimate <> '' then ' · ' || quote.estimate else '' end;
  end if;

  if sub + ship <= 0 then
    raise exception 'invalid_cart';
  end if;

  -- Retire this buyer's older unpaid orders that no capture has touched.
  for stale in
    select o.id from shop_orders o
    left join shop_paypal_checkouts c on c.shop_order_id = o.id
    where o.client_id = uid and o.status = 'awaiting_payment'
      and (c.shop_order_id is null or (c.capture_pending = false and c.capture_disposition = 'open' and c.capture_id is null))
    for update of o
  loop
    update shop_orders set status = 'cancelled' where id = stale.id;
  end loop;

  begin
    execute 'select email from auth.users where id = $1' into email using uid;
  exception when others then
    email := null;
  end;

  insert into shop_orders (
    client_id, contact_email, total, subtotal, currency, shipping_amount, shipping_method_id,
    shipping_label, shipping_country, shipping_address, fulfillment_status
  )
  values (
    uid, coalesce(email, ''), sub + ship, sub, 'USD', ship,
    case when has_physical then p_method_id end,
    label,
    case when has_physical then country end,
    address,
    case when has_physical then 'unfulfilled' end
  )
  returning id into new_id;

  insert into shop_order_items (order_id, product_id, title, unit_price, quantity, kind)
  select new_id, l.product_id, l.title, l.unit_price, l.quantity, l.kind from shop_cart_lines(p_items) l;

  return new_id;
end;
$$;

/* The one-click digital purchase from 0058, now refusing physical products (they need an address). */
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
  if product.kind <> 'digital' then
    raise exception 'invalid_cart';
  end if;

  if public.owns_shop_product(product.id) then
    raise exception 'already_owned';
  end if;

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
        update shop_orders set total = product.price, subtotal = product.price where id = existing.id;
        update shop_order_items set unit_price = product.price, title = product.title where order_id = existing.id;
      end if;
      return existing.id;
    end if;
    if checkout_row.amount = product.price
       and checkout_row.capture_pending = false
       and checkout_row.capture_disposition = 'open'
       and checkout_row.capture_id is null then
      return existing.id;
    end if;
    if checkout_row.capture_pending or checkout_row.capture_disposition <> 'open' or checkout_row.capture_id is not null then
      raise exception 'capture_in_progress';
    end if;
    update shop_orders set status = 'cancelled' where id = existing.id;
  end loop;

  begin
    execute 'select email from auth.users where id = $1' into email using uid;
  exception when others then
    email := null;
  end;

  insert into shop_orders (client_id, contact_email, total, subtotal, currency)
  values (uid, coalesce(email, ''), product.price, product.price, 'USD')
  returning id into new_id;

  insert into shop_order_items (order_id, product_id, title, unit_price, quantity, kind)
  values (new_id, product.id, product.title, product.price, 1, 'digital');

  return new_id;
end;
$$;

-- ---------- stock ----------

/* Before PayPal is asked to charge: refuse when an item sold out since the cart was priced. */
create or replace function public.shop_order_in_stock(p_shop_order_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not exists (
    select 1
    from shop_order_items i
    join shop_products p on p.id = i.product_id
    where i.order_id = p_shop_order_id and i.kind = 'physical' and p.stock is not null
    group by p.id, p.stock
    having p.stock < sum(i.quantity)
  );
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
  -- Products are locked in id order so two buyers of the last copy queue up here.
  perform 1 from shop_products p where p.id in (select product_id from shop_order_items where order_id = ord.id) order by p.id for update;
  if not public.shop_order_in_stock(ord.id) then
    raise exception 'not_payable: out_of_stock';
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

/* Paid orders take their physical items out of stock. Never below zero: a payment is never undone by a count. */
create or replace function public.shop_take_stock()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.status = 'awaiting_payment' and new.status = 'paid' then
    update shop_products p
    set stock = greatest(0, p.stock - t.qty)
    from (
      select product_id, sum(quantity)::int as qty
      from shop_order_items
      where order_id = new.id and kind = 'physical'
      group by product_id
    ) t
    where p.id = t.product_id and p.stock is not null;
  end if;
  return new;
end;
$$;

drop trigger if exists shop_orders_take_stock on shop_orders;
create trigger shop_orders_take_stock
  after update on shop_orders
  for each row execute function public.shop_take_stock();

-- ---------- grants ----------

revoke all on function public.shop_zone_for(text) from public;
revoke all on function public.shop_method_price(shop_shipping_methods, int) from public;
revoke all on function public.shop_cart_lines(jsonb) from public;
revoke all on function public.shop_shipping_quote(jsonb, text) from public;
revoke all on function public.create_shop_cart_order(jsonb, text, uuid, jsonb) from public;
revoke all on function public.create_shop_order(uuid) from public;
revoke all on function public.shop_order_in_stock(uuid) from public;
revoke all on function public.begin_shop_paypal_capture(text) from public;
revoke all on function public.shop_take_stock() from public;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    grant execute on function public.shop_shipping_quote(jsonb, text) to anon;
    revoke all on function public.create_shop_cart_order(jsonb, text, uuid, jsonb) from anon;
    revoke all on function public.create_shop_order(uuid) from anon;
    revoke all on function public.begin_shop_paypal_capture(text) from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function public.shop_shipping_quote(jsonb, text) to authenticated;
    grant execute on function public.create_shop_cart_order(jsonb, text, uuid, jsonb) to authenticated;
    grant execute on function public.create_shop_order(uuid) to authenticated;
    revoke all on function public.begin_shop_paypal_capture(text) from authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.begin_shop_paypal_capture(text) to service_role;
    grant execute on function public.shop_shipping_quote(jsonb, text) to service_role;
  end if;
end $$;
