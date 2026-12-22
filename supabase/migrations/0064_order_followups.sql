-- Automatic order emails.
--
--   * accepted but unpaid: a reminder on day 2 and day 5, slot released on day 10
--   * completed: one "order again" email 30 days later, with an opt-out
--
-- When each one is due is decided in src/lib/commissions/order-emails.ts and
-- sent by the daily /api/cron/order-emails. This migration adds what it has to
-- remember, and the one write it can't do with a plain update: releasing a
-- slot. Until this runs, the job does nothing.

alter table commission_requests
  add column if not exists payment_reminders smallint not null default 0,
  add column if not exists payment_reminded_at timestamptz,
  -- Set by the artist on /admin/requests/<id>: no reminders, no release.
  add column if not exists payment_followup_paused boolean not null default false,
  -- Set when the slot was given back because payment never came.
  add column if not exists released_at timestamptz,
  add column if not exists reorder_invited_at timestamptz;

alter table client_profiles
  -- Set when the client turned off "order again" emails. Order updates still go out.
  add column if not exists reorder_emails_off_at timestamptz;

-- Give an unpaid slot back. Checks everything again under a row lock, so a
-- payment or a pause that lands while the job is running always wins. Returns
-- false when the order is no longer due.
create or replace function public.release_unpaid_commission_request(p_request_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  req commission_requests;
  paypal_busy boolean := false;
begin
  select * into req from commission_requests where id = p_request_id for update;
  if not found
     or req.status <> 'awaiting_payment'
     or req.payment_followup_paused
     or req.payment_reminders < 2
     or req.payment_reminded_at is null
     -- Five calendar days in the job; four full ones here leaves room for the
     -- job starting at a slightly different time each day.
     or req.payment_reminded_at > now() - interval '4 days'
     -- A payment link added after the last reminder starts the count again.
     or req.payment_reminded_at < req.payment_url_set_at
     -- A client who wrote back isn't ignoring the order.
     or exists (
       select 1 from commission_messages m
       where m.request_id = req.id
         and not m.from_admin
         and m.created_at > now() - interval '4 days'
     )
  then
    return false;
  end if;

  -- The PayPal checkout table (0030) isn't installed everywhere.
  if to_regclass('public.commission_paypal_checkouts') is not null then
    execute
      'select exists (select 1 from public.commission_paypal_checkouts
         where request_id = $1
           and (capture_pending or capture_disposition <> ''open'' or capture_id is not null))'
      into paypal_busy using req.id;
    if paypal_busy then
      return false;
    end if;
  end if;

  update commission_requests set status = 'cancelled', released_at = now() where id = req.id;
  if req.service_id is not null then
    update services set slots_taken = greatest(0, slots_taken - 1) where id = req.service_id;
  end if;
  return true;
end;
$$;

revoke all on function public.release_unpaid_commission_request(uuid) from public, anon, authenticated;
grant execute on function public.release_unpaid_commission_request(uuid) to service_role;
