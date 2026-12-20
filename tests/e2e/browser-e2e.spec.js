const test=require("node:test");
const assert=require("node:assert/strict");
const {spawn}=require("node:child_process");
const {chromium}=require("playwright");
let server,browser;
const state={invited:[],roles:[],batchCalls:[],members:[{id:"member-1",user_id:"member-user-1",email:"staff@example.org",role:"editor",joined_at:"2026-12-20T10:00:00Z"}]};
const activeStatus={
 user:{id:"institution-owner",email:"owner@example.org",phone:null},is_admin:false,
 subscription:{user_id:"institution-owner",plan:"institution",status:"active",starts_at:"2026-12-20T00:00:00Z",expires_at:"2027-12-20T00:00:00Z",custom_templates_enabled:true,custom_watermark_enabled:true},
 entitlements:{plan:"institution",active:true,included_batch_actions:10000,custom_templates:true,custom_watermark:true,white_background:true,custom_background:true,bulk_tools:true,team_seats:25},
 usage:{month_key:"2026-12-01",batch_actions:4,included_batch_limit:10000,remaining:9996,credits:0},
 features:{batch_allowed:true,custom_templates:true,custom_watermark:true,white_background:true,custom_background:true,bulk_tools:true,watermark_mandatory:false},
 pricing:{institution:300000,plans:{institution:{amount_ugx:300000,duration_days:365,team_seats:25}}},
 team:null,team_invitations:[]
};
async function mockApi(page){
 await page.route("**/api/**",async route=>{
  const url=new URL(route.request().url()),path=url.pathname;
  let body={};
  try{body=route.request().postDataJSON()||{};}catch(_){}
  if(path==="/api/auth"&&url.searchParams.get("action")==="me")return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(activeStatus)});
  if(path==="/api/team"){
   if(body.action==="workspace")return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({team:{id:"team-1",name:"Test Institution",owner_id:"institution-owner",owner_email:"owner@example.org",role:"owner",is_owner:true,active:true,expires_at:activeStatus.subscription.expires_at},members:state.members,invitations:state.invited,pending_invitations:[],seats_used:2+state.invited.length,seat_limit:25,can_invite:true,can_manage:true})});
   if(body.action==="invite"){state.invited.push({id:"invite-1",email:body.email,role:body.role,status:"pending",expires_at:"2026-12-28T00:00:00Z"});return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,invitation:state.invited.at(-1),delivery:"sent",message:"Invitation email sent."})});}
   if(body.action==="update_role"){state.roles.push(body);state.members=state.members.map(m=>m.id===body.member_id?{...m,role:body.role}:m);return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,message:"Team role updated."})});}
   if(body.action==="remove_member"){state.members=state.members.filter(m=>m.id!==body.member_id);return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,message:"Member removed."})});}
   if(body.action==="revoke_invitation")return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,message:"Invitation revoked."})});
   return route.fulfill({status:400,contentType:"application/json",body:JSON.stringify({error:"Unexpected team action: "+body.action})});
  }
  if(path==="/api/billing"){
   state.batchCalls.push(body.action);
   if(body.action==="consume_batch")return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,reservation_id:"123e4567-e89b-42d3-a456-426614174000"})});
   if(body.action==="complete_batch")return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,result:{ok:true}})});
   if(body.action==="release_batch")return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,result:{ok:true}})});
   return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true})});
  }
  return route.fulfill({status:404,contentType:"application/json",body:JSON.stringify({error:"Unmocked API route"})});
 });
}
test("browser: institutional workspace, role management and real PDF card generation",async()=>{
 state.invited=[];state.roles=[];state.batchCalls=[];state.members=[{id:"member-1",user_id:"member-user-1",email:"staff@example.org",role:"editor",joined_at:"2026-12-20T10:00:00Z"}];
 const page=await browser.newPage({acceptDownloads:true});
 await page.addInitScript(()=>sessionStorage.setItem("joesStudioSession",JSON.stringify({access_token:"e2e-access-token",refresh_token:"e2e-refresh-token",expires_at:1890000000,token_type:"bearer"})));
 await mockApi(page);
 await page.goto("http://127.0.0.1:4173/",{waitUntil:"domcontentloaded"});
 await page.locator("#jsmOpen").waitFor({state:"visible"});
 await page.locator("#jsmOpen").click();
 await page.getByText("Institution team workspace",{exact:true}).waitFor();
 await page.locator('[name="team_email"]').fill("new.staff@example.org");
 await page.locator('[name="team_role"]').selectOption("editor");
 await page.locator('[data-jsm="team-invite"]').click();
 await page.getByText("Invitation email sent.",{exact:true}).waitFor();
 await page.locator("#jsmNoticeOverlay button").click();
 assert.equal(state.invited.length,1);
 assert.equal(state.invited[0].email,"new.staff@example.org");
 const roleSelect=page.locator('[data-team-role="member-1"]');
 await roleSelect.selectOption("viewer");
 await page.locator('[data-jsm="team-save-role"]').click();
 await page.getByText("Team role updated.",{exact:true}).waitFor();
 await page.locator("#jsmNoticeOverlay button").click();
 assert.equal(state.roles.at(-1).role,"viewer");
 await page.locator("#jsmPanel [data-jsm=\"close\"]").click();
 await page.getByRole("button",{name:/Student Batch/}).click();
 await page.locator("#studentBatchModal").waitFor({state:"visible"});
 const template='<!doctype html><html><head><style>#exam-card{width:85.6mm;height:54mm;box-sizing:border-box;border:1px solid #111;padding:5mm;background:#fff;font-family:Arial}h1{font-size:18pt}p{font-size:11pt}</style></head><body><div id="exam-card"><h1>{{Name}}</h1><p>{{Registration Number}}</p></div></body></html>';
 const csv="Name,Registration Number\nAlice Example,REG-001\nBrian Example,REG-002\n";
 await page.evaluate(async({template,csv})=>{
  await window.JoesStudentBatch.loadTemplate(new File([template],"e2e-student-card.html",{type:"text/html"}));
  await window.JoesStudentBatch.loadExcel(new File([csv],"students.csv",{type:"text/csv"}));
 },{template,csv});
 await page.waitForFunction(()=>window.JoesStudentBatch?.state?.rows?.length===2);
 await page.waitForFunction(()=>document.getElementById("studentBatchGenerate")&&!document.getElementById("studentBatchGenerate").disabled);
 const downloadPromise=page.waitForEvent("download",{timeout:60000});
 await page.locator("#studentBatchGenerate").click();
 const download=await downloadPromise;
 assert.match(download.suggestedFilename(),/e2e_student_card_batch_.*\.pdf$/);
 assert.ok(state.batchCalls.includes("consume_batch"));
 assert.ok(state.batchCalls.includes("complete_batch"));
 await page.close();
});
test.before(async()=>{
 server=spawn(process.execPath,["tests/e2e/server.js"],{cwd:process.cwd(),stdio:"ignore"});
 await new Promise((resolve,reject)=>{let tries=0;const poll=()=>{const net=require("node:net").connect(4173,"127.0.0.1");net.on("connect",()=>{net.end();resolve();});net.on("error",()=>{if(++tries>80)reject(new Error("Static server did not start"));else setTimeout(poll,100);});};poll();});
 browser=await chromium.launch({headless:true});
});
test.after(async()=>{if(browser)await browser.close();if(server)server.kill();});
