create or replace function public.accept_institution_invitation_v1(p_invitation_id uuid,p_user_id uuid,p_email text)
returns jsonb language plpgsql security definer set search_path=public,auth as $$
declare
 v_inv public.institution_team_invitations%rowtype;
 v_existing public.institution_team_members%rowtype;
 v_owner uuid;
 v_sub public.subscriptions%rowtype;
begin
 select * into v_inv from public.institution_team_invitations where id=p_invitation_id for update;
 if not found or v_inv.status<>'pending' or v_inv.expires_at<=now() then raise exception 'This invitation is no longer available'; end if;
 if lower(v_inv.email)<>lower(trim(p_email)) then raise exception 'Sign in with the email address that received this invitation'; end if;
 select owner_id into v_owner from public.institution_teams where id=v_inv.team_id;
 select * into v_sub from public.subscriptions where user_id=v_owner;
 if not found or v_sub.plan<>'institution' or v_sub.status<>'active' or v_sub.expires_at is null or v_sub.expires_at<=now() then
  raise exception 'The institution subscription is no longer active. Ask the institution owner to renew it before accepting.';
 end if;
 select * into v_existing from public.institution_team_members where user_id=p_user_id;
 if found and v_existing.team_id<>v_inv.team_id then raise exception 'This account already belongs to another institution team'; end if;
 if not found then insert into public.institution_team_members(team_id,user_id,role,invited_by) values(v_inv.team_id,p_user_id,v_inv.role,v_inv.invited_by); end if;
 update public.institution_team_invitations set status='accepted',accepted_at=now(),accepted_by=p_user_id where id=p_invitation_id;
 return jsonb_build_object('ok',true,'team_id',v_inv.team_id,'role',v_inv.role);
end; $$;
revoke all on function public.accept_institution_invitation_v1(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.accept_institution_invitation_v1(uuid,uuid,text) to service_role;
