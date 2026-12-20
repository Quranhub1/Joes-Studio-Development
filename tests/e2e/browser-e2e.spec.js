const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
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
async function mockApi(page,status=activeStatus){
 await page.route("**/api/**",async route=>{
  const url=new URL(route.request().url()),path=url.pathname;
  let body={};
  try{body=route.request().postDataJSON()||{};}catch(_){}
  if(path==="/api/auth"&&url.searchParams.get("action")==="me")return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(status)});
  if(path==="/api/team"){
   if(body.action==="workspace"){
    if(status.user.id==="invitee-user"&&!status.team)return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({team:null,members:[],invitations:[],pending_invitations:status.team_invitations,seats_used:0,seat_limit:25})});
    const team=status.team||{id:"team-1",name:"Test Institution",owner_id:"institution-owner",owner_email:"owner@example.org",role:"owner",is_owner:true,active:true,expires_at:activeStatus.subscription.expires_at};
    return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({team,members:status.user.id==="invitee-user"?[]:state.members,invitations:state.invited,pending_invitations:status.team_invitations||[],seats_used:2+state.invited.length,seat_limit:25,can_invite:team.role==="owner"||team.role==="admin",can_manage:team.role==="owner"})});
   }
   if(body.action==="invite"){state.invited.push({id:"invite-1",email:body.email,role:body.role,status:"pending",expires_at:"2026-12-28T00:00:00Z"});return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,invitation:state.invited.at(-1),delivery:"sent",message:"Invitation email sent."})});}
   if(body.action==="accept"){status.team={id:"team-1",name:"Test Institution",owner_id:"institution-owner",owner_email:"owner@example.org",role:"editor",is_owner:false,active:true,expires_at:activeStatus.subscription.expires_at};status.team_invitations=[];return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,message:"You have joined the institution team."})});}
   if(body.action==="update_role"){state.roles.push(body);state.members=state.members.map(m=>m.id===body.member_id?{...m,role:body.role}:m);return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,message:"Team role updated."})});}
   if(body.action==="remove_member"){state.members=state.members.filter(m=>m.id!==body.member_id);return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,message:"Member removed."})});}
   if(body.action==="revoke_invitation")return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,message:"Invitation revoked."})});
   return route.fulfill({status:400,contentType:"application/json",body:JSON.stringify({error:"Unexpected team action: "+body.action})});
  }
  if(path==="/api/billing"){
   state.batchCalls.push(body.action);
   if(body.action==="request_payment"){
    state.paymentRequests.push({id:"payment-1",email:status.user.email,plan:body.plan,amount_ugx:300000,payment_reference:body.payment_reference,status:"pending",requested_at:"2026-12-21T00:00:00Z"});
    return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({request:state.paymentRequests.at(-1),message:"Payment request submitted. Your plan remains locked until the administrator approves it."})});
   }
   if(body.action==="admin_list")return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({requests:state.paymentRequests})});
   if(body.action==="admin_review"){
    const item=state.paymentRequests.find(x=>x.id===body.request_id);if(item)item.status=body.decision==="approve"?"approved":"rejected";
    return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,status:item?.status,message:"Payment reviewed."})});
   }
   if(body.action==="consume_batch")return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,reservation_id:"123e4567-e89b-42d3-a456-426614174000"})});
   if(body.action==="complete_batch")return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,result:{ok:true}})});
   if(body.action==="release_batch")return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true,result:{ok:true}})});
   return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({ok:true})});
  }
  return route.fulfill({status:404,contentType:"application/json",body:JSON.stringify({error:"Unmocked API route"})});
 });
}
test("browser: institutional workspace, role management and real PDF card generation",async()=>{
 state.invited=[];state.roles=[];state.batchCalls=[];state.paymentRequests=[];state.members=[{id:"member-1",user_id:"member-user-1",email:"staff@example.org",role:"editor",joined_at:"2026-12-20T10:00:00Z"}];
 const page=await browser.newPage({acceptDownloads:true});
 await page.addInitScript(()=>sessionStorage.setItem("joesStudioSession",JSON.stringify({access_token:"e2e-access-token",refresh_token:"e2e-refresh-token",expires_at:1890000000,token_type:"bearer"})));
 await mockApi(page);
 await page.goto("http://127.0.0.1:4173/",{waitUntil:"domcontentloaded"});
 const welcome=page.locator("#welcomeModal");
 if(await welcome.isVisible())await page.getByRole("button",{name:"Close template library"}).click();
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
 const inviteeStatus={...activeStatus,user:{id:"invitee-user",email:"new.staff@example.org",phone:null},subscription:{user_id:"invitee-user",plan:"free",status:"active",starts_at:null,expires_at:null},entitlements:{...activeStatus.entitlements,plan:"free",active:false,custom_templates:false,custom_watermark:false},team:null,team_invitations:[state.invited[0]]};
 const inviteePage=await browser.newPage();
 await inviteePage.addInitScript(()=>sessionStorage.setItem("joesStudioSession",JSON.stringify({access_token:"invitee-token",refresh_token:"invitee-refresh",expires_at:1890000000,token_type:"bearer"})));
 await mockApi(inviteePage,inviteeStatus);
 await inviteePage.goto("http://127.0.0.1:4173/",{waitUntil:"domcontentloaded"});
 await inviteePage.locator("#jsmOpen").waitFor({state:"visible"});
 await inviteePage.locator("#jsmOpen").click();
 await inviteePage.getByRole("button",{name:"Accept invitation"}).waitFor();
 await inviteePage.getByRole("button",{name:"Accept invitation"}).click();
 await inviteePage.getByText("You have joined the institution team.",{exact:true}).waitFor();
 assert.equal(inviteeStatus.team.role,"editor");
 await inviteePage.locator("#jsmNoticeOverlay button").click();
 await inviteePage.close();
 const roleSelect=page.locator('[data-team-role="member-1"]');
 await roleSelect.selectOption("viewer");
 await page.locator('[data-jsm="team-save-role"]').click();
 await page.getByText("Team role updated.",{exact:true}).waitFor();
 await page.locator("#jsmNoticeOverlay button").click();
 assert.equal(state.roles.at(-1).role,"viewer");
 await page.locator("#jsmPanel [data-jsm=\"close\"]").click();
 await page.evaluate(()=>window.JoesStudentBatch.open());
 await page.locator("#studentBatchModal").waitFor({state:"visible"});
 const template='<!doctype html><html><head><style>#exam-card{width:85.6mm;height:54mm;box-sizing:border-box;border:1px solid #111;padding:5mm;background:#fff;font-family:Arial}h1{font-size:18pt}p{font-size:11pt}</style></head><body><div id="exam-card"><h1>{{Name}}</h1><p>{{Registration Number}}</p></div></body></html>';
 const csv="Name,Registration Number\nAlice Example,REG-001\nBrian Example,REG-002\n";
 await page.evaluate(async({template,csv})=>{
  await window.JoesStudentBatch.loadTemplate(new File([template],"e2e-student-card.html",{type:"text/html"}));
  await window.JoesStudentBatch.loadExcel(new File([csv],"students.csv",{type:"text/csv"}));
 },{template,csv});
 await page.waitForFunction(()=>window.JoesStudentBatch?.state?.rows?.length===2);
 await page.waitForFunction(()=>document.getElementById("studentBatchGenerate")&&!document.getElementById("studentBatchGenerate").disabled);
 await page.evaluate(()=>document.getElementById("joes-pwa-install-card")?.remove());
 const downloadPromise=page.waitForEvent("download",{timeout:60000});
 await page.locator("#studentBatchGenerate").click();
 const download=await downloadPromise;
 assert.match(download.suggestedFilename(),/e2e-student-card_batch_.*\.pdf$/);
 const pdfPath=await download.path();
 const pdfBytes=fs.readFileSync(pdfPath);
 assert.equal(pdfBytes.subarray(0,5).toString(),"%PDF-");
 assert.ok(pdfBytes.length>1500);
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


test("browser: individual Photo Studio applies per-student edits without replacing the original",async()=>{
 const page=await browser.newPage();
 await page.goto("http://127.0.0.1:4173/",{waitUntil:"domcontentloaded"});
 await page.evaluate(()=>{
  const row={Photo:"portrait.png",__embeddedPhoto:"data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p1sAAAAASUVORK5CYII="};
  window.__photoStudioTestRow=row;
  window.JoesStudentBatch.state.templateFields=["Photo"];
  window.JoesStudentBatch.enhanceStudentPhoto=async source=>source;
  window.JoesStudentBatch.openRowPhotoStudio(row);
 });
 await page.locator("#joesIndividualPhotoStudio").waitFor({state:"visible"});
 await page.getByText(/Automatic processing complete/).waitFor();
 await page.locator("#joesIndividualPhotoStudio [data-photo-apply]").click({force:true});
 await page.waitForTimeout(100);
 console.log("Photo Studio apply debug",await page.evaluate(()=>({status:document.querySelector("#joesIndividualPhotoStudio p")?.textContent,started:document.getElementById("joesIndividualPhotoStudio")?.dataset.applyStarted,hasProcessed:document.getElementById("joesIndividualPhotoStudio")?.dataset.hasProcessed,busy:document.getElementById("joesIndividualPhotoStudio")?.dataset.renderBusy,keys:Object.keys(window.__photoStudioTestRow?.__photoOverrides||{})})));
 await page.waitForFunction(()=>Object.keys(window.__photoStudioTestRow?.__photoOverrides||{}).length>0);
 const result=await page.evaluate(()=>({
  override:Object.values(window.__photoStudioTestRow.__photoOverrides)[0],
  original:window.__photoStudioTestRow.__embeddedPhoto
 }));
 assert.equal(result.override,result.original);
 assert.ok(result.original.startsWith("data:image/png;base64,"));
 await page.close();
});


test("browser: standalone AI Photo Studio adds a processed portrait to the main canvas",async()=>{
 const page=await browser.newPage();
 await page.goto("http://127.0.0.1:4173/",{waitUntil:"domcontentloaded"});
 await page.waitForFunction(()=>window.App?.tools?.openPhotoStudio&&window.App?.canvas);
 await page.evaluate(()=>{
  const png="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p1sAAAAASUVORK5CYII=";
  window.JoesImageIO.prepare=async()=>({dataUrl:png});
  window.JoesStudentPhotoEnhancer.process=async(source,options)=>{
   window.__standalonePhotoOptions=options;
   window.JoesStudentPhotoEnhancer.lastReport={backgroundCoverage:.94,edgeWhiteRatio:.96,faceDetected:true,faceMean:145,warnings:[]};
   return source;
  };
  window.App.tools.openPhotoStudio();
 });
 const before=await page.evaluate(()=>window.App.canvas.getObjects().length);
 await page.locator("#joesCanvasPhotoStudio [data-file]").setInputFiles({name:"portrait.png",mimeType:"image/png",buffer:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p1sAAAAASUVORK5CYII=","base64")});
 await page.getByText(/Automatic enhancement complete/).waitFor();
 const options=await page.evaluate(()=>window.__standalonePhotoOptions);
 assert.equal(options.auto,true);
 assert.equal(options.whiteBackground,true);
 assert.equal(options.backgroundMode,"soft");
 await page.locator("#joesCanvasPhotoStudio [data-add]").click();
 await page.waitForFunction(()=>!document.getElementById("joesCanvasPhotoStudio"));
 await page.waitForFunction(beforeCount=>window.App.canvas.getObjects().length===beforeCount+1,before);
 await page.close();
});


test("browser: standalone AI Photo Studio adds a processed portrait to the main canvas",async()=>{
 const page=await browser.newPage();
 await page.goto("http://127.0.0.1:4173/",{waitUntil:"domcontentloaded"});
 await page.waitForFunction(()=>window.App?.tools?.openPhotoStudio&&window.App?.canvas);
 await page.evaluate(()=>{
  const png="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p1sAAAAASUVORK5CYII=";
  window.JoesImageIO.prepare=async()=>({dataUrl:png});
  window.JoesStudentPhotoEnhancer.process=async(source,options)=>{
   window.__standalonePhotoOptions=options;
   window.JoesStudentPhotoEnhancer.lastReport={backgroundCoverage:.94,edgeWhiteRatio:.96,faceDetected:true,faceMean:145,warnings:[]};
   return source;
  };
  window.App.tools.openPhotoStudio();
 });
 const before=await page.evaluate(()=>window.App.canvas.getObjects().length);
 await page.locator("#joesCanvasPhotoStudio [data-file]").setInputFiles({name:"portrait.png",mimeType:"image/png",buffer:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p1sAAAAASUVORK5CYII=","base64")});
 await page.getByText(/Automatic enhancement complete/).waitFor();
 const options=await page.evaluate(()=>window.__standalonePhotoOptions);
 assert.equal(options.auto,true);
 assert.equal(options.whiteBackground,true);
 assert.equal(options.backgroundMode,"soft");
 await page.locator("#joesCanvasPhotoStudio [data-add]").click();
 await page.waitForFunction(()=>!document.getElementById("joesCanvasPhotoStudio"));
 await page.waitForFunction(beforeCount=>window.App.canvas.getObjects().length===beforeCount+1,before);
 await page.close();
});

test("browser: Mobile Money request stays pending until administrator approval",async()=>{
 state.paymentRequests=[];state.batchCalls=[];
 const freeStatus={...activeStatus,user:{id:"free-user",email:"free@example.org",phone:null},subscription:{user_id:"free-user",plan:"free",status:"active",starts_at:null,expires_at:null},entitlements:{...activeStatus.entitlements,plan:"free",active:false,included_batch_actions:2,custom_templates:false,custom_watermark:false,team_seats:1},features:{batch_allowed:true,custom_templates:false,custom_watermark:false,white_background:false,custom_background:false,bulk_tools:false,watermark_mandatory:true},team:null,team_invitations:[]};
 const userPage=await browser.newPage();
 await userPage.addInitScript(()=>sessionStorage.setItem("joesStudioSession",JSON.stringify({access_token:"free-user-token",refresh_token:"free-user-refresh",expires_at:1890000000,token_type:"bearer"})));
 await mockApi(userPage,freeStatus);
 await userPage.goto("http://127.0.0.1:4173/",{waitUntil:"domcontentloaded"});
 await userPage.locator("#jsmOpen").waitFor({state:"visible"});
 await userPage.locator("#jsmOpen").click();
 await userPage.locator("#jsmPlan").selectOption("institution");
 await userPage.locator('#jsmPanel [name="payment_reference"]').fill("E2E-MOBILE-MONEY-REFERENCE");
 await userPage.locator('#jsmPanel [data-jsm="request"]').click();
 await userPage.getByText("Payment request submitted. Your plan remains locked until the administrator approves it.",{exact:true}).waitFor();
 assert.equal(state.paymentRequests[0].status,"pending");
 assert.equal(freeStatus.entitlements.active,false);
 await userPage.locator("#jsmNoticeOverlay button").click();
 await userPage.locator("#jsmPanel [data-jsm=\"close\"]").click();
 await userPage.close();

 const adminStatus={...activeStatus,is_admin:true,user:{id:"admin-user",email:"admin@example.org",phone:null},team:null,team_invitations:[]};
 const adminPage=await browser.newPage();
 await adminPage.addInitScript(()=>sessionStorage.setItem("joesStudioSession",JSON.stringify({access_token:"admin-e2e-token",refresh_token:"admin-e2e-refresh",expires_at:1890000000,token_type:"bearer"})));
 await mockApi(adminPage,adminStatus);
 adminPage.on("dialog",dialog=>dialog.accept());
 await adminPage.goto("http://127.0.0.1:4173/",{waitUntil:"domcontentloaded"});
 await adminPage.locator("#jsmOpen").waitFor({state:"visible"});
 await adminPage.locator("#jsmOpen").click();
 await adminPage.getByRole("button",{name:"Refresh payment requests"}).waitFor();
 await adminPage.getByRole("button",{name:"Approve & activate"}).waitFor();
 await adminPage.getByRole("button",{name:"Approve & activate"}).click();
 await adminPage.getByText("Payment approved; plan activated.",{exact:true}).waitFor();
 assert.equal(state.paymentRequests[0].status,"approved");
 await adminPage.close();
});
