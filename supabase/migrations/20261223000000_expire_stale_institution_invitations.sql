create or replace function public.create_institution_invitation_v1(
  p_team_id uuid,p_owner_id uuid,p_email text,p_role text
) returns jsonb
language plpgsql security definer set search_path=public,auth as $$
declare
  v_team public.institution_teams%rowtype;
  v_sub public.subscriptions%rowtype;
  v_seats integer;
  v_inv public.institution_team_invitations%rowtype;
  v_email text := lower(trim(p_email));
begin
  if p_role not in ('admin','editor','viewer') then raise exception 'Invalid team role'; end if;
  if v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'Enter a valid email address'; end if;
  select * into v_team from public.institution_teams where id=p_team_id for update;
  if not found or v_team.owner_id<>p_owner_id then raise exception 'Institution team not found'; end if;
  update public.institution_team_invitations set status='expired'
    where team_id=p_team_id and status='pending' and expires_at<=now();
  select * into v_sub from public.subscriptions where user_id=p_owner_id;
  if not found or v_sub.plan<>'institution' or v_sub.status<>'active' or v_sub.expires_at is null or v_sub.expires_at<=now() then
    raise exception 'An active Institution annual subscription is required to manage team seats';
  end if;
  if exists(select 1 from public.institution_team_members m join auth.users u on u.id=m.user_id where m.team_id=p_team_id and lower(u.email)=v_email) then
    raise exception 'This email is already a member of the institution team';
  end if;
  if exists(select 1 from public.institution_team_invitations i where i.team_id=p_team_id and lower(i.email)=v_email and i.status='pending' and i.expires_at>now()) then
    raise exception 'An invitation for this email is already pending';
  end if;
  select 1 + (select count(*) from public.institution_team_members where team_id=p_team_id)
         + (select count(*) from public.institution_team_invitations where team_id=p_team_id and status='pending' and expires_at>now())
    into v_seats;
  if v_seats>=25 then raise exception 'The Institution plan is limited to 25 seats, including the owner and pending invitations'; end if;
  insert into public.institution_team_invitations(team_id,email,role,invited_by)
    values(p_team_id,v_email,p_role,p_owner_id) returning * into v_inv;
  return jsonb_build_object('id',v_inv.id,'email',v_inv.email,'role',v_inv.role,'status',v_inv.status,'expires_at',v_inv.expires_at,'seats_used',v_seats+1,'seat_limit',25);
end;
$$;
