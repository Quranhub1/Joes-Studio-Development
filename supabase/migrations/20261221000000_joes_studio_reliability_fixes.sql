-- Joes Studio reliability fixes: atomic payment review and refundable batch reservations.
-- Existing payment references were checked for duplicates before adding this global unique index.
create unique index if not exists payment_requests_payment_reference_unique
  on public.payment_requests (lower(btrim(payment_reference)));

create table if not exists public.batch_action_reservations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  month_key date not null,
  source text not null check (source in ('included','credit','admin')),
  status text not null default 'reserved' check (status in ('reserved','completed','released','expired')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 minutes'),
  completed_at timestamptz
);
create index if not exists batch_action_reservations_user_status_idx
  on public.batch_action_reservations(user_id,status,expires_at);
alter table public.batch_action_reservations enable row level security;
revoke all on public.batch_action_reservations from anon, authenticated;

create or replace function public.review_payment_request_v2(
  p_request_id uuid,
  p_admin_id uuid,
  p_decision text,
  p_note text default '',
  p_expected_amount integer default 0,
  p_duration_days integer default 0
) returns jsonb
language plpgsql security definer set search_path=public as $$
declare
  v_request public.payment_requests%rowtype;
  v_sub public.subscriptions%rowtype;
  v_now timestamptz := now();
  v_base timestamptz;
  v_expiry timestamptz;
begin
  if p_decision not in ('approve','reject') then raise exception 'Invalid payment decision'; end if;
  select * into v_request from public.payment_requests where id=p_request_id for update;
  if not found or v_request.status <> 'pending' then raise exception 'Payment request is missing or already reviewed'; end if;

  if p_decision='approve' then
    if p_expected_amount <= 0 or v_request.amount_ugx <> p_expected_amount then
      raise exception 'Payment amount does not match configured plan price';
    end if;
    if p_duration_days < 1 or p_duration_days > 365 then raise exception 'Invalid subscription duration'; end if;
    perform pg_advisory_xact_lock(hashtextextended(v_request.user_id::text, 0));
    select * into v_sub from public.subscriptions where user_id=v_request.user_id for update;
    v_base := case
      when found and v_sub.status='active' and v_sub.plan<>'free' and v_sub.expires_at>v_now then v_sub.expires_at
      else v_now
    end;
    v_expiry := v_base + make_interval(days => p_duration_days);
    insert into public.subscriptions(user_id,plan,status,starts_at,expires_at,custom_templates_enabled,custom_watermark_enabled,updated_at)
    values(v_request.user_id,v_request.plan,'active',v_now,v_expiry,true,true,v_now)
    on conflict(user_id) do update set
      plan=excluded.plan,status='active',
      starts_at=case when public.subscriptions.status='active' and public.subscriptions.expires_at>v_now then public.subscriptions.starts_at else excluded.starts_at end,
      expires_at=v_expiry,custom_templates_enabled=true,custom_watermark_enabled=true,updated_at=v_now;
    update public.payment_requests
      set status='approved',reviewed_at=v_now,reviewed_by=p_admin_id,admin_note=left(coalesce(p_note,''),500)
      where id=p_request_id;
    return jsonb_build_object('ok',true,'status','approved','expires_at',v_expiry);
  end if;

  update public.payment_requests
    set status='rejected',reviewed_at=v_now,reviewed_by=p_admin_id,admin_note=left(coalesce(p_note,''),500)
    where id=p_request_id;
  return jsonb_build_object('ok',true,'status','rejected');
end;
$$;
revoke all on function public.review_payment_request_v2(uuid,uuid,text,text,integer,integer) from public,anon,authenticated;
grant execute on function public.review_payment_request_v2(uuid,uuid,text,text,integer,integer) to service_role;

create or replace function public.reserve_batch_action_v3(
  p_user_id uuid,
  p_included_limit integer,
  p_bypass_limit boolean default false
) returns jsonb
language plpgsql security definer set search_path=public as $$
declare
  v_month date := date_trunc('month',now() at time zone 'UTC')::date;
  v_count integer;
  v_reserved integer;
  v_credits integer;
  v_source text;
  v_reservation uuid;
  v_expired public.batch_action_reservations%rowtype;
begin
  if p_included_limit < 0 then raise exception 'Invalid included usage limit'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 1));

  -- Expire abandoned reservations and return any credit they temporarily held.
  for v_expired in
    select * from public.batch_action_reservations
    where user_id=p_user_id and status='reserved' and expires_at<=now()
    for update
  loop
    if v_expired.source='credit' then
      insert into public.credit_wallet(user_id,credits) values(p_user_id,1)
      on conflict(user_id) do update set credits=public.credit_wallet.credits+1,updated_at=now();
      insert into public.credit_ledger(user_id,delta,reason,reference)
      values(p_user_id,1,'batch_action','batch-reservation:'||v_expired.id::text||':refund')
      on conflict(reference) do nothing;
    end if;
    update public.batch_action_reservations set status='expired' where id=v_expired.id;
  end loop;

  insert into public.monthly_usage(user_id,month_key,batch_actions)
  values(p_user_id,v_month,0) on conflict(user_id,month_key) do nothing;
  select batch_actions into v_count from public.monthly_usage
  where user_id=p_user_id and month_key=v_month for update;
  select count(*) into v_reserved from public.batch_action_reservations
  where user_id=p_user_id and month_key=v_month and status='reserved'
    and source in ('included','admin') and expires_at>now();

  if p_bypass_limit then
    v_source := 'admin';
  elsif v_count + v_reserved < p_included_limit then
    v_source := 'included';
  else
    insert into public.credit_wallet(user_id,credits) values(p_user_id,0) on conflict(user_id) do nothing;
    select credits into v_credits from public.credit_wallet where user_id=p_user_id for update;
    if coalesce(v_credits,0)<=0 then
      return jsonb_build_object('allowed',false,'batch_actions',v_count,'month_key',v_month,'credits',0);
    end if;
    v_source := 'credit';
  end if;

  insert into public.batch_action_reservations(user_id,month_key,source)
  values(p_user_id,v_month,v_source) returning id into v_reservation;
  if v_source='credit' then
    update public.credit_wallet set credits=credits-1,updated_at=now()
    where user_id=p_user_id returning credits into v_credits;
    insert into public.credit_ledger(user_id,delta,reason,reference)
    values(p_user_id,-1,'batch_action','batch-reservation:'||v_reservation::text||':debit');
  end if;
  return jsonb_build_object('allowed',true,'reservation_id',v_reservation,'month_key',v_month,'source',v_source,'batch_actions',v_count,'credits',v_credits);
end;
$$;
revoke all on function public.reserve_batch_action_v3(uuid,integer,boolean) from public,anon,authenticated;
grant execute on function public.reserve_batch_action_v3(uuid,integer,boolean) to service_role;

create or replace function public.complete_batch_action_v3(p_user_id uuid,p_reservation_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_res public.batch_action_reservations%rowtype; v_count integer;
begin
  select * into v_res from public.batch_action_reservations
  where id=p_reservation_id and user_id=p_user_id for update;
  if not found then raise exception 'Batch reservation not found'; end if;
  if v_res.status='completed' then return jsonb_build_object('ok',true,'duplicate',true,'source',v_res.source); end if;
  if v_res.status<>'reserved' or v_res.expires_at<=now() then raise exception 'Batch reservation is no longer active'; end if;
  if v_res.source in ('included','admin') then
    update public.monthly_usage set batch_actions=batch_actions+1,updated_at=now()
    where user_id=p_user_id and month_key=v_res.month_key returning batch_actions into v_count;
  end if;
  update public.batch_action_reservations set status='completed',completed_at=now() where id=p_reservation_id;
  return jsonb_build_object('ok',true,'source',v_res.source,'batch_actions',v_count);
end;
$$;
revoke all on function public.complete_batch_action_v3(uuid,uuid) from public,anon,authenticated;
grant execute on function public.complete_batch_action_v3(uuid,uuid) to service_role;

create or replace function public.release_batch_action_v3(p_user_id uuid,p_reservation_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_res public.batch_action_reservations%rowtype; v_credits integer;
begin
  select * into v_res from public.batch_action_reservations
  where id=p_reservation_id and user_id=p_user_id for update;
  if not found then raise exception 'Batch reservation not found'; end if;
  if v_res.status in ('released','expired') then return jsonb_build_object('ok',true,'duplicate',true,'status',v_res.status); end if;
  if v_res.status='completed' then raise exception 'Completed batch actions cannot be refunded'; end if;
  if v_res.source='credit' then
    insert into public.credit_wallet(user_id,credits) values(p_user_id,1)
    on conflict(user_id) do update set credits=public.credit_wallet.credits+1,updated_at=now()
    returning credits into v_credits;
    insert into public.credit_ledger(user_id,delta,reason,reference)
    values(p_user_id,1,'batch_action','batch-reservation:'||v_res.id::text||':refund')
    on conflict(reference) do nothing;
  end if;
  update public.batch_action_reservations set status='released' where id=p_reservation_id;
  return jsonb_build_object('ok',true,'status','released','credits',v_credits);
end;
$$;
revoke all on function public.release_batch_action_v3(uuid,uuid) from public,anon,authenticated;
grant execute on function public.release_batch_action_v3(uuid,uuid) to service_role;
