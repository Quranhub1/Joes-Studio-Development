const L=require("./_lib");
module.exports=async function(req,res){
 if(L.handleCors(req,res))return;
 if(req.method!=="POST")return L.json(res,405,{error:"Method not allowed."});
 if(!L.configured())return L.json(res,503,{error:"Institution teams are not configured."});
 try{
  const b=L.bodyOf(req),action=String(b.action||""),{user}=await L.requireUser(req);await L.ensureProfile(user);
  if(action==="workspace"){
   let access=await L.effectiveAccessFor(user.id,user.email);
   if(!access.team&&access.subscription?.plan==="institution"&&access.subscription.status==="active"&&access.subscription.expires_at&&new Date(access.subscription.expires_at).getTime()>Date.now()){
    const existing=await L.db("institution_teams?owner_id=eq."+encodeURIComponent(user.id)+"&select=id");
    if(!Array.isArray(existing)||!existing.length)await L.db("institution_teams?on_conflict=owner_id",{method:"POST",prefer:"resolution=merge-duplicates,return=representation",body:{owner_id:user.id,name:String(b.name||"Institution Workspace").trim().slice(0,100)||"Institution Workspace"}});
    access=await L.effectiveAccessFor(user.id,user.email);
   }
   const pending=await L.pendingTeamInvitations(user.email);
   if(!access.team)return L.json(res,200,{team:null,pending_invitations:pending,members:[],invitations:[],seats_used:0,seat_limit:25});
   if(!access.team.active)return L.json(res,403,{error:"The institution team is locked because its annual subscription is not active."});
   const [memberRows,inviteRows,ownerProfiles]=await Promise.all([
    L.db("institution_team_members?team_id=eq."+encodeURIComponent(access.team.id)+"&select=id,user_id,role,invited_by,joined_at&order=joined_at.asc"),
    L.db("institution_team_invitations?team_id=eq."+encodeURIComponent(access.team.id)+"&status=eq.pending&expires_at=gt."+encodeURIComponent(new Date().toISOString())+"&select=id,email,role,status,created_at,expires_at&order=created_at.desc"),
    L.db("profiles?id=eq."+encodeURIComponent(access.ownerId)+"&select=id,email")
   ]);
   const members=Array.isArray(memberRows)?memberRows:[],ids=members.map(x=>x.user_id);
   const profiles=ids.length?await L.db("profiles?select=id,email,phone&id=in.("+ids.map(encodeURIComponent).join(",")+")"):[];
   const profileById=Object.fromEntries((profiles||[]).map(x=>[x.id,x]));
   const ownerProfile=Array.isArray(ownerProfiles)?ownerProfiles[0]:null;
   const seatsUsed=L.teamSeatCount(members.length,Array.isArray(inviteRows)?inviteRows.length:0);
   return L.json(res,200,{team:{id:access.team.id,name:access.team.name,owner_id:access.ownerId,owner_email:ownerProfile?.email||null,role:access.role,is_owner:access.role==="owner",active:true,expires_at:access.subscription.expires_at},members:members.map(x=>({...x,email:profileById[x.user_id]?.email||"Member",phone:profileById[x.user_id]?.phone||null})),invitations:inviteRows||[],pending_invitations:pending,seats_used:seatsUsed,seat_limit:25,can_invite:access.role==="owner"||access.role==="admin",can_manage:access.role==="owner"});
  }
  if(action==="invite"){
   const access=await L.effectiveAccessFor(user.id,user.email),email=String(b.email||"").trim().toLowerCase(),role=String(b.role||"editor");
   if(!access.team||!access.team.active||!L.canInviteForRole(access.role))return L.json(res,403,{error:"Only an active institution owner or team administrator can invite members."});
   if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return L.json(res,400,{error:"Enter a valid email address."});
   if(email===String(user.email).toLowerCase())return L.json(res,400,{error:"You are already the institution owner or a team member."});
   const created=await L.db("rpc/create_institution_invitation_v1",{method:"POST",body:{p_team_id:access.team.id,p_owner_id:access.ownerId,p_email:email,p_role:role}});
   try{
    await L.supa("/auth/v1/invite?redirect_to="+encodeURIComponent(String(process.env.APP_URL||"https://joesstudio.vercel.app/")),{method:"POST",body:{email,data:{joes_studio_invitation_id:created.id,joes_studio_team_id:access.team.id}}});
    return L.json(res,200,{ok:true,invitation:created,delivery:"sent",message:"Invitation email sent. The member must accept it using the invited email address."});
   }catch(e){
    const detail=String(e.message||"").toLowerCase();
    if(e.status===422||e.status===409||detail.includes("already registered")||detail.includes("already exists"))
     return L.json(res,200,{ok:true,invitation:created,delivery:"existing_account",message:"This email already has an account. The invitation is saved; ask the user to sign in with this email and accept it in Account & Plans."});
    await L.db("institution_team_invitations?id=eq."+encodeURIComponent(created.id),{method:"DELETE",prefer:"return=minimal"});
    throw e;
   }
  }
  if(action==="accept"){
   const id=String(b.invitation_id||"").trim();
   if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))return L.json(res,400,{error:"Invalid invitation."});
   const result=await L.db("rpc/accept_institution_invitation_v1",{method:"POST",body:{p_invitation_id:id,p_user_id:user.id,p_email:user.email}});
   return L.json(res,200,{ok:true,result,message:"You have joined the institution team."});
  }
  if(action==="update_role"){
   const access=await L.effectiveAccessFor(user.id,user.email);
   if(!access.team||access.role!=="owner")return L.json(res,403,{error:"Only the institution owner can change team roles."});
   const memberId=String(b.member_id||"").trim(),role=String(b.role||"");
   if(!["admin","editor","viewer"].includes(role))return L.json(res,400,{error:"Choose a valid team role."});
   const rows=await L.db("institution_team_members?id=eq."+encodeURIComponent(memberId)+"&team_id=eq."+encodeURIComponent(access.team.id)+"&select=id");
   if(!Array.isArray(rows)||!rows.length)return L.json(res,404,{error:"Team member not found."});
   await L.db("institution_team_members?id=eq."+encodeURIComponent(memberId)+"&team_id=eq."+encodeURIComponent(access.team.id),{method:"PATCH",body:{role}});
   return L.json(res,200,{ok:true,role,message:"Team role updated."});
  }
  if(action==="remove_member"){
   const access=await L.effectiveAccessFor(user.id,user.email);
   if(!access.team||access.role!=="owner")return L.json(res,403,{error:"Only the institution owner can remove team members."});
   const memberId=String(b.member_id||"").trim();
   const rows=await L.db("institution_team_members?id=eq."+encodeURIComponent(memberId)+"&team_id=eq."+encodeURIComponent(access.team.id)+"&select=id");
   if(!Array.isArray(rows)||!rows.length)return L.json(res,404,{error:"Team member not found."});
   await L.db("institution_team_members?id=eq."+encodeURIComponent(memberId)+"&team_id=eq."+encodeURIComponent(access.team.id),{method:"DELETE",prefer:"return=minimal"});
   return L.json(res,200,{ok:true,message:"Member removed from the institution team."});
  }
  if(action==="revoke_invitation"){
   const access=await L.effectiveAccessFor(user.id,user.email);
   if(!access.team||access.role!=="owner")return L.json(res,403,{error:"Only the institution owner can revoke invitations."});
   const id=String(b.invitation_id||"").trim();
   const rows=await L.db("institution_team_invitations?id=eq."+encodeURIComponent(id)+"&team_id=eq."+encodeURIComponent(access.team.id)+"&status=eq.pending&select=id");
   if(!Array.isArray(rows)||!rows.length)return L.json(res,404,{error:"Pending invitation not found."});
   await L.db("institution_team_invitations?id=eq."+encodeURIComponent(id),{method:"PATCH",body:{status:"revoked"}});
   return L.json(res,200,{ok:true,message:"Invitation revoked."});
  }
  if(action==="leave"){
   const access=await L.effectiveAccessFor(user.id,user.email);
   if(!access.team||access.role==="owner")return L.json(res,403,{error:"The institution owner cannot leave their own team."});
   await L.db("institution_team_members?user_id=eq."+encodeURIComponent(user.id)+"&team_id=eq."+encodeURIComponent(access.team.id),{method:"DELETE",prefer:"return=minimal"});
   return L.json(res,200,{ok:true,message:"You have left the institution team."});
  }
  return L.json(res,400,{error:"Unknown team action."});
 }catch(error){return L.errorResponse(res,error);}
};
