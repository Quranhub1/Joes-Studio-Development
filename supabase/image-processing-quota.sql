-- Joes Studio: monthly image-processing quotas.
-- Run after monetization.sql and monetization-expansion.sql in Supabase SQL Editor.
-- One completed unique photo enhancement counts as one image. Preview renders are
-- not counted by the client; failed/cancelled work releases its reservation.

create table if not exists public.image_processing_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  month_key date not null,
  images_processed integer not null default 0 check (images_processed >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, month_key)
);

create table if not exists public.image_processing_reservations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade,
  month_key date not null,
  status text not null default 'reserved' check (status in ('reserved','completed','released')),
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists image_processing_reservations_active_idx
  on public.image_processing_reservations(user_id, month_key, status, created_at);

alter table public.image_processing_usage enable row level security;
alter table public.image_processing_reservations enable row level security;
revoke all on public.image_processing_usage, public.image_processing_reservations from anon, authenticated;

create or replace function public.reserve_image_processing(
  p_user_id uuid, p_actor_id uuid, p_monthly_limit integer, p_bypass_limit boolean default false
) returns jsonb language plpgsql security definer set search_path=public as $$
declare
  v_month date := date_trunc('month', now() at time zone 'UTC')::date;
  v_used integer := 0;
  v_pending integer := 0;
  v_reservation uuid;
begin
  if p_user_id is null or p_actor_id is null then raise exception 'user_id and actor_id are required'; end if;
  insert into public.image_processing_usage(user_id,month_key,images_processed)
  values(p_user_id,v_month,0) on conflict(user_id,month_key) do nothing;
  select images_processed into v_used from public.image_processing_usage
    where user_id=p_user_id and month_key=v_month for update;

  update public.image_processing_reservations set status='released'
    where user_id=p_user_id and month_key=v_month and status='reserved'
      and created_at < now() - interval '30 minutes';
  select count(*) into v_pending from public.image_processing_reservations
    where user_id=p_user_id and month_key=v_month and status='reserved';

  if not p_bypass_limit and v_used+v_pending >= greatest(0,p_monthly_limit) then
    return jsonb_build_object('allowed',false,'images_processed',v_used,
      'reserved',v_pending,'limit',p_monthly_limit,'month_key',v_month);
  end if;

  insert into public.image_processing_reservations(user_id,actor_id,month_key)
    values(p_user_id,p_actor_id,v_month) returning id into v_reservation;
  return jsonb_build_object('allowed',true,'reservation_id',v_reservation,
    'images_processed',v_used,'reserved',v_pending+1,'limit',
    case when p_bypass_limit then null else p_monthly_limit end,'month_key',v_month);
end; $$;

create or replace function public.complete_image_processing(p_actor_id uuid,p_reservation_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_row public.image_processing_reservations%rowtype; v_used integer;
begin
  select * into v_row from public.image_processing_reservations
    where id=p_reservation_id for update;
  if not found then raise exception 'Image-processing reservation not found'; end if;
  if v_row.actor_id<>p_actor_id then raise exception 'Reservation actor mismatch'; end if;
  if v_row.status='completed' then
    select images_processed into v_used from public.image_processing_usage
      where user_id=v_row.user_id and month_key=v_row.month_key;
    return jsonb_build_object('ok',true,'duplicate',true,'images_processed',v_used,'month_key',v_row.month_key);
  end if;
  if v_row.status<>'reserved' then raise exception 'Reservation is no longer active'; end if;
  update public.image_processing_usage set images_processed=images_processed+1,updated_at=now()
    where user_id=v_row.user_id and month_key=v_row.month_key returning images_processed into v_used;
  update public.image_processing_reservations set status='completed',completed_at=now() where id=p_reservation_id;
  return jsonb_build_object('ok',true,'duplicate',false,'images_processed',v_used,'month_key',v_row.month_key);
end; $$;

create or replace function public.release_image_processing(p_actor_id uuid,p_reservation_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_row public.image_processing_reservations%rowtype;
begin
  select * into v_row from public.image_processing_reservations
    where id=p_reservation_id for update;
  if not found then return jsonb_build_object('ok',true,'released',false); end if;
  if v_row.actor_id<>p_actor_id then raise exception 'Reservation actor mismatch'; end if;
  if v_row.status='reserved' then
    update public.image_processing_reservations set status='released' where id=p_reservation_id;
    return jsonb_build_object('ok',true,'released',true);
  end if;
  return jsonb_build_object('ok',true,'released',false,'status',v_row.status);
end; $$;

revoke all on function public.reserve_image_processing(uuid,uuid,integer,boolean) from public,anon,authenticated;
revoke all on function public.complete_image_processing(uuid,uuid) from public,anon,authenticated;
revoke all on function public.release_image_processing(uuid,uuid) from public,anon,authenticated;
grant execute on function public.reserve_image_processing(uuid,uuid,integer,boolean) to service_role;
grant execute on function public.complete_image_processing(uuid,uuid) to service_role;
grant execute on function public.release_image_processing(uuid,uuid) to service_role;
