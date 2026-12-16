-- Extra product images, shown after the cover on the product page.
-- Apply after 0061. Safe to run again.
--
-- [{ "url": "...", "alt": "..." }], in display order.
alter table public.shop_products add column if not exists gallery jsonb not null default '[]'::jsonb;

comment on column public.shop_products.gallery is
  'Extra product images after the cover: [{url, alt}], in display order.';
