-- Product page tabs: Description, Product details, Note.
-- The long description stays in `description`; specs and buyer notes get
-- their own fields so the page can show each in its own tab. Safe to run again.

alter table public.shop_products add column if not exists details text not null default '';
alter table public.shop_products add column if not exists note text not null default '';

comment on column public.shop_products.details is
  'Product details tab: one spec per line, "Label: value" lines show as a table.';
comment on column public.shop_products.note is
  'Note tab: what the buyer should know before buying (licence, colours, delivery).';

-- Extra product images, shown after the cover on the product page:
-- [{ "url": "...", "alt": "..." }], in display order.
alter table public.shop_products add column if not exists gallery jsonb not null default '[]'::jsonb;

comment on column public.shop_products.gallery is
  'Extra product images after the cover: [{url, alt}], in display order.';
