-- Reviews from other platforms, and the shorter site menu.
--
-- 1. A quote added by hand can say where it was first posted (Fiverr, VGen or
--    elsewhere) and link to it, so visitors can tell it apart from a verified
--    review written on this site. A verified review never carries a source: a
--    client wrote it here.
-- 2. The menu becomes Services, For Studios, Work, Shop, About. Gallery is now
--    a tab of Work; the footer lists the pages the menu leaves out.
--
-- Safe to run again: a menu that already links to /studios is left alone, so
-- changes made later in Site Settings -> Menu are kept.

alter table testimonials
  add column if not exists source text,
  add column if not exists source_url text;

alter table testimonials drop constraint if exists testimonials_source_check;
alter table testimonials add constraint testimonials_source_check check (
  (source is null or source in ('fiverr', 'vgen', 'other'))
  and (source_url is null or (source is not null and source_url like 'https://%'))
  and (source is null or request_id is null)
);

alter table site_settings
  alter column nav_links set default '[
    {"label": "Services", "href": "/services"},
    {"label": "For Studios", "href": "/studios"},
    {"label": "Work", "href": "/work"},
    {"label": "Shop", "href": "/shop"},
    {"label": "About", "href": "/about"}
  ]'::jsonb;

update site_settings
set nav_links = '[
    {"label": "Services", "href": "/services"},
    {"label": "For Studios", "href": "/studios"},
    {"label": "Work", "href": "/work"},
    {"label": "Shop", "href": "/shop"},
    {"label": "About", "href": "/about"}
  ]'::jsonb
where jsonb_typeof(nav_links) = 'array'
  and not exists (
    select 1
    from jsonb_array_elements(site_settings.nav_links) as link
    where link->>'href' = '/studios'
  );
