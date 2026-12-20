-- Institution team workspace. All access is mediated by the authenticated server API.
create table if not exists public.institution_teams (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references auth.users(id) on delete cascade,
  name text not null default 'Institution Workspace',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.institution_team_members (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.institution_teams(id) on delete cascade,
  user_id uuid not null unique references auth.users(id) on delete cascade,
  role text not null check (role in ('admin','editor','viewer')),
  invited_by uuid not null references auth.users(id),
  joined_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique(team_id,user_id)
);
create table if not exists public.institution_team_invitations (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.institution_teams(id) on delete cascade,
  email text not null,
  role text not null check (role in ('admin','editor','viewer')),
  invited_by uuid not null references auth.users(id),
  status text not null default 'pending' check (status in ('pending','accepted','revoked','expired')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  accepted_by uuid references auth.users(id)
);
create unique index if not exists institution_team_pending_invite_email_unique
  on public.institution_team_invitations(team_id,lower(email)) where status='pending';
create index if not exists institution_team_members_team_idx on public.institution_team_members(team_id);
create index if not exists institution_team_invitations_team_status_idx on public.institution_team_invitations(team_id,status,expires_at);
create table if not exists public.institution_team_batch_reservations (
  reservation_id uuid primary key references public.batch_action_reservations(id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists institution_team_batch_actor_idx on public.institution_team_batch_reservations(actor_id,reservation_id);
alter table public.institution_teams enable row level security;
alter table public.institution_team_members enable row level security;
alter table public.institution_team_invitations enable row level security;
alter table public.institution_team_batch_reservations enable row level security;
revoke all on public.institution_teams,public.institution_team_members,public.institution_team_invitations,public.institution_team_batch_reservations from anon,authenticated;
grant all on public.institution_teams,public.institution_team_members,public.institution_team_invitations,public.institution_team_batch_reservations to service_role;

create or replace function public.create_institution_invitation_v1(p_team_id uuid,p_owner_id uuid,p_email text,p_role text)
returns jsonb language plpgsql security definer set search_path=public,auth as $$
declare v_team public.institution_teams%rowtype; v_sub public.subscriptions%rowtype; v_seats integer; v_inv public.institution_team_invitations%rowtype; v_email text:=lower(trim(p_email));
begin
 if p_role not in ('admin','editor','viewer') then raise exception 'Invalid team role'; end if;
 if v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'Enter a valid email address'; end if;
 select * into v_team from public.institution_teams where id=p_team_id for update;
 if not found or v_team.owner_id<>p_owner_id then raise exception 'Institution team not found'; end if;
 select * into v_sub from public.subscriptions where user_id=p_owner_id;
 if not found or v_sub.plan<>'institution' or v_sub.status<>'active' or v_sub.expires_at is null or v_sub.expires_at<=now() then raise exception 'An active Institution annual subscription is required to manage team seats'; end if;
 if exists(select 1 from public.institution_team_members m join auth.users u on u.id=m.user_id where m.team_id=p_team_id and lower(u.email)=v_email) then raise exception 'This email is already a member of the institution team'; end if;
 if exists(select 1 from public.institution_team_invitations i where i.team_id=p_team_id and lower(i.email)=v_email and i.status='pending' and i.expires_at>now()) then raise exception 'An invitation for this email is already pending'; end if;
 select 1+(select count(*) from public.institution_team_members where team_id=p_team_id)+(select count(*) from public.institution_team_invitations where team_id=p_team_id and status='pending' and expires_at>now()) into v_seats;
 if v_seats>=25 then raise exception 'The Institution plan is limited to 25 seats, including the owner and pending invitations'; end if;
 insert into public.institution_team_invitations(team_id,email,role,invited_by) values(p_team_id,v_email,p_role,p_owner_id) returning * into v_inv;
 return jsonb_build_object('id',v_inv.id,'email',v_inv.email,'role',v_inv.role,'status',v_inv.status,'expires_at',v_inv.expires_at,'seats_used',v_seats+1,'seat_limit',25);
end; $$;
revoke all on function public.create_institution_invitation_v1(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.create_institution_invitation_v1(uuid,uuid,text,text) to service_role;

create or replace function public.accept_institution_invitation_v1(p_invitation_id uuid,p_user_id uuid,p_email text)
returns jsonb language plpgsql security definer set search_path=public,auth as $$
declare v_inv public.institution_team_invitations%rowtype; v_existing public.institution_team_members%rowtype;
begin
 select * into v_inv from public.institution_team_invitations where id=p_invitation_id for update;
 if not found or v_inv.status<>'pending' or v_inv.expires_at<=now() then raise exception 'This invitation is no longer available'; end if;
 if lower(v_inv.email)<>lower(trim(p_email)) then raise exception 'Sign in with the email address that received this invitation'; end if;
 select * into v_existing from public.institution_team_members where user_id=p_user_id;
 if found and v_existing.team_id<>v_inv.team_id then raise exception 'This account already belongs to another institution team'; end if;
 if not found then insert into public.institution_team_members(team_id,user_id,role,invited_by) values(v_inv.team_id,p_user_id,v_inv.role,v_inv.invited_by); end if;
 update public.institution_team_invitations set status='accepted',accepted_at=now(),accepted_by=p_user_id where id=p_invitation_id;
 return jsonb_build_object('ok',true,'team_id',v_inv.team_id,'role',v_inv.role);
end; $$;
revoke all on function public.accept_institution_invitation_v1(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.accept_institution_invitation_v1(uuid,uuid,text) to service_role;
