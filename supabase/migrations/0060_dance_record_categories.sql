-- The dance record is more than battle results: it also lists judging,
-- teaching and event organizing. Each row now belongs to one section of
-- /dance. Existing rows are battle results, so they default to 'achievement'.

alter table public.battles
  add column if not exists category text not null default 'achievement';

alter table public.battles
  drop constraint if exists battles_category_check;

alter table public.battles
  add constraint battles_category_check
  check (category in ('achievement', 'judge', 'teacher', 'organizer'));

comment on column public.battles.category is
  'Section on /dance: achievement, judge, teacher or organizer.';
