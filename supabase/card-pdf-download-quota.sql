-- Joes Studio: monthly card-PDF download entitlement.
-- Run once in the Supabase SQL Editor after monetization.sql and monetization-expansion.sql.
-- The API must call consume_card_pdf_download with the authenticated user's UUID
-- and a fresh request UUID for each deliberate download. Never call this RPC from
-- browser code with a service-role key.

create table if not exists public.card_pdf_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  month_key date not null,
  downloads integer not null default 0 check (downloads >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, month_key)
);

create table if not exists public.card_pdf_download_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  month_key date not null,
  plan text not null check (plan in ('free','pro','business','institution')),
  created_at timestamptz not null default now(),
  unique (user_id, request_id)
);

alter table public.card_pdf_usage enable row level security;
alter table public.card_pdf_download_events enable row level security;
revoke all on public.card_pdf_usage, public.card_pdf_download_events from anon, authenticated;

create or replace function public.consume_card_pdf_download(
  p_user_id uuid,
  p_request_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_month date := date_trunc('month', now() at time zone 'UTC')::date;
  v_plan text := 'free';
  v_count integer := 0;
  v_inserted integer := 0;
begin
  if p_user_id is null or p_request_id is null then
    raise exception 'user_id and request_id are required';
  end if;

  -- Resolve the entitlement on the server. Expired or inactive paid plans fall
  -- back to Free; no client-supplied plan value is trusted.
  select case
    when s.plan in ('pro','business','institution')
      and s.status = 'active'
      and (s.expires_at is null or s.expires_at > now())
    then s.plan
    else 'free'
  end
  into v_plan
  from public.subscriptions s
  where s.user_id = p_user_id;

  v_plan := coalesce(v_plan, 'free');

  insert into public.card_pdf_usage(user_id, month_key, downloads)
  values (p_user_id, v_month, 0)
  on conflict (user_id, month_key) do nothing;

  -- Serialize concurrent downloads so two requests cannot both consume the
  -- final Free allowance.
  select downloads into v_count
  from public.card_pdf_usage
  where user_id = p_user_id and month_key = v_month
  for update;

  -- Idempotent retries must not consume a second download.
  if exists (
    select 1 from public.card_pdf_download_events
    where user_id = p_user_id and request_id = p_request_id
  ) then
    return jsonb_build_object(
      'allowed', true, 'duplicate', true, 'plan', v_plan,
      'downloads', v_count,
      'limit', case when v_plan = 'free' then 2 else null end,
      'month_key', v_month
    );
  end if;

  if v_plan = 'free' and v_count >= 2 then
    return jsonb_build_object(
      'allowed', false, 'duplicate', false, 'plan', v_plan,
      'downloads', v_count, 'limit', 2, 'month_key', v_month,
      'reason', 'free_monthly_card_pdf_limit_reached'
    );
  end if;

  insert into public.card_pdf_download_events(user_id, request_id, month_key, plan)
  values (p_user_id, p_request_id, v_month, v_plan)
  on conflict (user_id, request_id) do nothing;
  get diagnostics v_inserted = row_count;

  if v_inserted = 1 then
    update public.card_pdf_usage
    set downloads = downloads + 1, updated_at = now()
    where user_id = p_user_id and month_key = v_month
    returning downloads into v_count;
  end if;

  return jsonb_build_object(
    'allowed', true, 'duplicate', false, 'plan', v_plan,
    'downloads', v_count,
    'limit', case when v_plan = 'free' then 2 else null end,
    'month_key', v_month
  );
end;
$$;

revoke all on function public.consume_card_pdf_download(uuid, uuid) from public, anon, authenticated;
grant execute on function public.consume_card_pdf_download(uuid, uuid) to service_role;
