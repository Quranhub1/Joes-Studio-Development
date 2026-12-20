-- Monthly card-PDF quota: Free users get two card-PDF downloads per month.
-- Paid plans and administrators bypass the limit. Failed exports release their reservation.
create table if not exists public.card_pdf_monthly_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  month_key date not null,
  downloads integer not null default 0 check (downloads >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, month_key)
);

create table if not exists public.card_pdf_download_reservations (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references auth.users(id) on delete cascade,
  quota_user_id uuid not null references auth.users(id) on delete cascade,
  month_key date not null,
  counted boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.card_pdf_monthly_usage enable row level security;
alter table public.card_pdf_download_reservations enable row level security;
grant select, insert, update, delete on public.card_pdf_monthly_usage to service_role;
grant select, insert, update, delete on public.card_pdf_download_reservations to service_role;

create index if not exists card_pdf_download_reservations_actor_idx
  on public.card_pdf_download_reservations(actor_id);

create or replace function public.reserve_card_pdf_download(
  p_user_id uuid,
  p_actor_id uuid,
  p_monthly_limit integer default 2,
  p_bypass_limit boolean default false
) returns jsonb
language plpgsql security invoker set search_path=public
as $$
declare
  v_month date := date_trunc('month', now() at time zone 'utc')::date;
  v_count integer := 0;
  v_id uuid;
begin
  if p_bypass_limit then
    insert into public.card_pdf_download_reservations(actor_id,quota_user_id,month_key,counted)
    values(p_actor_id,p_user_id,v_month,false) returning id into v_id;
    return jsonb_build_object('allowed',true,'reservation_id',v_id,'downloads',null,'limit',null,'unlimited',true);
  end if;

  insert into public.card_pdf_monthly_usage(user_id,month_key,downloads)
  values(p_user_id,v_month,0)
  on conflict(user_id,month_key) do nothing;

  update public.card_pdf_monthly_usage
     set downloads=downloads+1,updated_at=now()
   where user_id=p_user_id and month_key=v_month and downloads < greatest(0,p_monthly_limit)
   returning downloads into v_count;

  if not found then
    select downloads into v_count from public.card_pdf_monthly_usage
     where user_id=p_user_id and month_key=v_month;
    return jsonb_build_object('allowed',false,'downloads',coalesce(v_count,0),'limit',greatest(0,p_monthly_limit),'month_key',v_month);
  end if;

  insert into public.card_pdf_download_reservations(actor_id,quota_user_id,month_key,counted)
  values(p_actor_id,p_user_id,v_month,true) returning id into v_id;
  return jsonb_build_object('allowed',true,'reservation_id',v_id,'downloads',v_count,'limit',greatest(0,p_monthly_limit),'month_key',v_month,'unlimited',false);
end;
$$;

create or replace function public.release_card_pdf_download(
  p_actor_id uuid,
  p_reservation_id uuid
) returns jsonb
language plpgsql security definer set search_path=public
as $$
declare
  r public.card_pdf_download_reservations%rowtype;
begin
  select * into r from public.card_pdf_download_reservations
   where id=p_reservation_id and actor_id=p_actor_id for update;
  if not found then
    return jsonb_build_object('released',false);
  end if;
  delete from public.card_pdf_download_reservations where id=r.id;
  if r.counted then
    update public.card_pdf_monthly_usage
       set downloads=greatest(0,downloads-1),updated_at=now()
     where user_id=r.quota_user_id and month_key=r.month_key;
  end if;
  return jsonb_build_object('released',true);
end;
$$;

revoke all on function public.reserve_card_pdf_download(uuid,uuid,integer,boolean) from public, anon, authenticated;
revoke all on function public.release_card_pdf_download(uuid,uuid) from public, anon, authenticated;
grant execute on function public.reserve_card_pdf_download(uuid,uuid,integer,boolean) to service_role;
grant execute on function public.release_card_pdf_download(uuid,uuid) to service_role;

create or replace function public.complete_card_pdf_download(
  p_actor_id uuid,
  p_reservation_id uuid
) returns jsonb
language plpgsql security definer set search_path=public
as $$
declare
  v_deleted integer;
begin
  delete from public.card_pdf_download_reservations
   where id=p_reservation_id and actor_id=p_actor_id;
  get diagnostics v_deleted = row_count;
  return jsonb_build_object('completed',v_deleted=1);
end;
$$;

revoke all on function public.complete_card_pdf_download(uuid,uuid) from public, anon, authenticated;
grant execute on function public.complete_card_pdf_download(uuid,uuid) to service_role;
