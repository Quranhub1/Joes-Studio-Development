const SUPABASE_URL = String(process.env.SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || "";
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const ADMIN_EMAIL = "kaigwaakram123@gmail.com", PAYMENT_PHONE = "0749846848", PAYMENT_RECIPIENT = "KABALI MADINA";
const CREDIT_PACK_PRICE_UGX = Math.max(1, Math.floor(Number(process.env.CREDIT_PACK_PRICE_UGX || 10000) || 10000));
const CREDIT_PACK_SIZE = 100;
const ALLOWED_ORIGINS = String(process.env.ALLOWED_ORIGINS || "").split(",").map(x=>x.trim()).filter(Boolean);
function handleCors(req,res){
 const origin=String(req.headers.origin||"").replace(/\/$/,"");
 if(origin){
  let sameOrigin=false;try{sameOrigin=new URL(origin).host===String(req.headers.host||"");}catch(_){}
  if(!sameOrigin&&!ALLOWED_ORIGINS.includes(origin)){json(res,403,{error:"This website is not allowed to use the Joes Studio API."});return true;}
  res.setHeader("Access-Control-Allow-Origin",origin);
  res.setHeader("Vary","Origin");
  res.setHeader("Access-Control-Allow-Methods","GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers","Authorization, Content-Type");
 }
 if(req.method==="OPTIONS"){res.statusCode=204;res.end();return true;}
 return false;
}
function configured(){return Boolean(SUPABASE_URL&&SUPABASE_ANON_KEY&&SUPABASE_SERVICE_ROLE_KEY);}
function json(res,status,body){res.statusCode=status;res.setHeader("Content-Type","application/json; charset=utf-8");res.setHeader("Cache-Control","no-store");res.end(JSON.stringify(body));}
function bodyOf(req){if(req.body&&typeof req.body==="object")return req.body;try{return JSON.parse(req.body||"{}");}catch(_){return{};}}
async function supa(path,options={}){const service=options.service!==false,key=service?SUPABASE_SERVICE_ROLE_KEY:SUPABASE_ANON_KEY;const headers={apikey:key,Authorization:"Bearer "+(options.token||key),"Content-Type":"application/json",...(options.headers||{})};const response=await fetch(SUPABASE_URL+path,{method:options.method||"GET",headers,body:options.body===undefined?undefined:JSON.stringify(options.body)});const text=await response.text();let data;try{data=text?JSON.parse(text):null;}catch(_){data=text;}if(!response.ok){const e=new Error(data?.msg||data?.message||data?.error_description||data?.error||"Supabase request failed.");e.status=response.status;e.details=data;throw e;}return data;}
function bearer(req){const m=String(req.headers.authorization||"").match(/^Bearer\s+(.+)$/i);return m?m[1]:"";}
async function requireUser(req){const token=bearer(req);if(!token){const e=new Error("Sign in to continue.");e.status=401;throw e;}const user=await supa("/auth/v1/user",{service:false,token});if(!user?.id||!user?.email){const e=new Error("Your session has expired. Please sign in again.");e.status=401;throw e;}const isAdmin=String(user.email).toLowerCase()===ADMIN_EMAIL; if(!isAdmin&&configured()){const rows=await db("profiles?id=eq."+encodeURIComponent(user.id)+"&select=is_banned,ban_reason");const profile=Array.isArray(rows)?rows[0]:null;if(profile?.is_banned){const e=new Error(profile.ban_reason||"This account has been suspended. Contact the administrator.");e.status=403;throw e;}} return{user,token,isAdmin};}
async function db(path,options={}){return supa("/rest/v1/"+path,{...options,service:true,headers:{Prefer:options.prefer||"return=representation",...(options.headers||{})}});}
async function ensureProfile(user){await db("profiles?on_conflict=id",{method:"POST",prefer:"resolution=merge-duplicates,return=minimal",body:{id:user.id,email:user.email,phone:user.user_metadata?.phone||null,updated_at:new Date().toISOString()}});}
const PLAN_CATALOG={free:{label:"Free",amount_ugx:0,duration_days:0,included_batch_actions:2,image_processing_limit:20,custom_templates:false,custom_watermark:false,white_background:false,custom_background:false,bulk_tools:false,team_seats:1},pro:{label:"Pro",amount_ugx:29000,duration_days:30,included_batch_actions:300,image_processing_limit:500,custom_templates:true,custom_watermark:true,white_background:true,custom_background:true,bulk_tools:false,team_seats:1},business:{label:"Business",amount_ugx:79000,duration_days:30,included_batch_actions:1500,image_processing_limit:3000,custom_templates:true,custom_watermark:true,white_background:true,custom_background:true,bulk_tools:true,team_seats:5},institution:{label:"Institution",amount_ugx:300000,duration_days:365,included_batch_actions:10000,image_processing_limit:10000,custom_templates:true,custom_watermark:true,white_background:true,custom_background:true,bulk_tools:true,team_seats:25}};
function planInfo(plan){const p=PLAN_CATALOG[plan];return p?{plan,...p,available:plan!=="free"}:null;}
function entitlementFor(subscription,isAdmin){const plan=isAdmin?"institution":(PLAN_CATALOG[subscription?.plan]?subscription.plan:"free"),p=PLAN_CATALOG[plan];const active=!!isAdmin||(plan!=="free"&&subscription?.status==="active"&&subscription?.expires_at&&new Date(subscription.expires_at).getTime()>Date.now());return{plan:active?plan:"free",included_batch_actions:active?p.included_batch_actions:PLAN_CATALOG.free.included_batch_actions,custom_templates:active&&p.custom_templates,custom_watermark:active&&p.custom_watermark,white_background:active&&p.white_background,custom_background:active&&p.custom_background,bulk_tools:active&&p.bulk_tools,team_seats:active?p.team_seats:1,active};}
async function subscriptionFor(userId){const rows=await db("subscriptions?user_id=eq."+encodeURIComponent(userId)+"&select=*");const row=Array.isArray(rows)?rows[0]:null;if(!row||row.plan==="free")return row||{user_id:userId,plan:"free",status:"active",starts_at:null,expires_at:null,custom_templates_enabled:false,custom_watermark_enabled:false};if(row.expires_at&&new Date(row.expires_at).getTime()<=Date.now())return{...row,status:"expired",custom_templates_enabled:false,custom_watermark_enabled:false};if(row.status==="active")return row;return{user_id:userId,plan:"free",status:"active",starts_at:null,expires_at:null,custom_templates_enabled:false,custom_watermark_enabled:false};}

async function teamAccessFor(userId){
 const owned=await db("institution_teams?owner_id=eq."+encodeURIComponent(userId)+"&select=id,owner_id,name,created_at,updated_at");
 if(Array.isArray(owned)&&owned[0])return{team:owned[0],ownerId:userId,role:"owner",isOwner:true};
 const memberships=await db("institution_team_members?user_id=eq."+encodeURIComponent(userId)+"&select=id,team_id,user_id,role,invited_by,joined_at");
 const membership=Array.isArray(memberships)?memberships[0]:null;
 if(!membership)return null;
 const teams=await db("institution_teams?id=eq."+encodeURIComponent(membership.team_id)+"&select=id,owner_id,name,created_at,updated_at");
 const team=Array.isArray(teams)?teams[0]:null;
 return team?{team,ownerId:team.owner_id,role:membership.role,isOwner:false,membership}:null;
}
async function pendingTeamInvitations(email){
 if(!email)return[];
 const rows=await db("institution_team_invitations?email=eq."+encodeURIComponent(String(email).trim().toLowerCase())+"&status=eq.pending&expires_at=gt."+encodeURIComponent(new Date().toISOString())+"&select=id,team_id,email,role,expires_at,created_at&order=created_at.desc");
 return Array.isArray(rows)?rows:[];
}
async function effectiveAccessFor(userId,email){
 const team=await teamAccessFor(userId);
 if(team){
  const subscription=await subscriptionFor(team.ownerId);
  const active=subscription?.plan==="institution"&&subscription.status==="active"&&subscription.expires_at&&new Date(subscription.expires_at).getTime()>Date.now();
  return{team:{...team.team,role:team.role,is_owner:team.isOwner,active:!!active},role:team.role,ownerId:team.ownerId,quotaUserId:team.ownerId,subscription:active?subscription:{user_id:userId,plan:"free",status:"active",starts_at:null,expires_at:null,custom_templates_enabled:false,custom_watermark_enabled:false},active:!!active,pendingInvitations:[]};
 }
 return{team:null,role:null,ownerId:userId,quotaUserId:userId,subscription:await subscriptionFor(userId),active:true,pendingInvitations:await pendingTeamInvitations(email)};
}
function canGenerateForRole(role){return role==="owner"||role==="admin"||role==="editor";}
function canInviteForRole(role){return role==="owner"||role==="admin";}
function teamSeatCount(memberCount,pendingInvitationCount){return 1+Math.max(0,Number(memberCount)||0)+Math.max(0,Number(pendingInvitationCount)||0);}
function validTeamRole(role){return ["admin","editor","viewer"].includes(String(role||""));}
async function usageFor(userId){const now=new Date(),monthKey=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),1)).toISOString().slice(0,10);const[rows,wallet,images]=await Promise.all([db("monthly_usage?user_id=eq."+encodeURIComponent(userId)+"&month_key=eq."+monthKey+"&select=*"),db("credit_wallet?user_id=eq."+encodeURIComponent(userId)+"&select=credits"),db("image_processing_usage?user_id=eq."+encodeURIComponent(userId)+"&month_key=eq."+monthKey+"&select=images_processed").catch(()=>[])]);return{month_key:monthKey,batch_actions:Array.isArray(rows)&&rows[0]?Number(rows[0].batch_actions||0):0,images_processed:Array.isArray(images)&&images[0]?Number(images[0].images_processed||0):0,credits:Array.isArray(wallet)&&wallet[0]?Number(wallet[0].credits||0):0};}
function publicStatus(user,isAdmin,subscription,usage){const ent=entitlementFor(subscription,isAdmin),paid=ent.active;const expiryDays=subscription.expires_at?Math.ceil((new Date(subscription.expires_at).getTime()-Date.now())/86400000):null;const expiry_notice=!isAdmin&&subscription.plan!=="free"&&subscription.expires_at?{expired:expiryDays<=0,days_remaining:Math.max(0,expiryDays),level:expiryDays<=0?"expired":expiryDays<=1?"urgent":expiryDays<=3?"soon":"normal"}:null;const remaining=Math.max(0,ent.included_batch_actions-usage.batch_actions);return{user:{id:user.id,email:user.email,phone:user.user_metadata?.phone||null},is_admin:isAdmin,subscription,entitlements:{...ent,image_processing_limit:PLAN_CATALOG[ent.plan]?.image_processing_limit||20},expiry_notice,usage:{...usage,included_batch_limit:ent.included_batch_actions,image_processing_limit:PLAN_CATALOG[ent.plan]?.image_processing_limit||20,image_processing_remaining:Math.max(0,(PLAN_CATALOG[ent.plan]?.image_processing_limit||20)-(usage.images_processed||0)),monthly_free_limit:2,remaining,credits:usage.credits||0,overage_actions:Math.max(0,usage.batch_actions-ent.included_batch_actions)},features:{batch_allowed:remaining>0||(usage.credits||0)>0,custom_templates:ent.custom_templates&&(isAdmin||subscription.custom_templates_enabled!==false),custom_watermark:ent.custom_watermark&&(isAdmin||subscription.custom_watermark_enabled!==false),white_background:ent.white_background,custom_background:ent.custom_background,bulk_tools:ent.bulk_tools,watermark_mandatory:!paid},pricing:{pro:29000,business:79000,institution:300000,credit_pack:CREDIT_PACK_PRICE_UGX,credit_pack_size:CREDIT_PACK_SIZE,currency:"UGX",plans:PLAN_CATALOG},payment:{phone:PAYMENT_PHONE,recipient:PAYMENT_RECIPIENT}};}
function errorResponse(res,error){const status=Number(error.status)||500;if(status>=500)console.error("Joes Studio monetization error:",error.details||error.message);json(res,status,{error:status>=500?"The service could not complete the request. Please try again or contact the administrator.":error.message});}
module.exports={handleCors,ADMIN_EMAIL,PAYMENT_PHONE,PAYMENT_RECIPIENT,CREDIT_PACK_PRICE_UGX,CREDIT_PACK_SIZE,PLAN_CATALOG,entitlementFor,configured,json,bodyOf,supa,db,requireUser,ensureProfile,planInfo,subscriptionFor,teamAccessFor,pendingTeamInvitations,effectiveAccessFor,canGenerateForRole,canInviteForRole,teamSeatCount,validTeamRole,usageFor,publicStatus,errorResponse};
