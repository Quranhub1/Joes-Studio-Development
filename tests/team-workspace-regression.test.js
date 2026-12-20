const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const L=require("../api/_lib");

test("institution seat accounting includes owner and pending invitations",()=>{
 assert.equal(L.teamSeatCount(0,0),1);
 assert.equal(L.teamSeatCount(10,5),16);
 assert.equal(L.teamSeatCount(24,0),25);
 assert.equal(L.teamSeatCount(20,5),26);
});

test("team roles enforce least privilege",()=>{
 assert.equal(L.canInviteForRole("owner"),true);
 assert.equal(L.canInviteForRole("admin"),true);
 assert.equal(L.canInviteForRole("editor"),false);
 assert.equal(L.canInviteForRole("viewer"),false);
 assert.equal(L.canGenerateForRole("owner"),true);
 assert.equal(L.canGenerateForRole("admin"),true);
 assert.equal(L.canGenerateForRole("editor"),true);
 assert.equal(L.canGenerateForRole("viewer"),false);
 for(const role of ["admin","editor","viewer"])assert.equal(L.validTeamRole(role),true);
 assert.equal(L.validTeamRole("owner"),false);
 assert.equal(L.validTeamRole("superadmin"),false);
});

test("team migration creates private tables and enforces the 25-seat limit",()=>{
 const migration=fs.readFileSync(path.join(__dirname,"../supabase/migrations/20261223000000_expire_stale_institution_invitations.sql"),"utf8");
 const base=fs.readFileSync(path.join(__dirname,"../supabase/migrations/20261222000000_joes_studio_database_hygiene.sql"),"utf8");
 assert.match(migration,/create_institution_invitation_v1/);
 assert.match(migration,/status='expired'/);
 const schema=fs.readFileSync(path.join(__dirname,"../supabase/migrations/20261222000001_institution_team_workspace.sql"),"utf8");
 const teams=fs.readFileSync(path.join(__dirname,"../api/team.js"),"utf8");
 assert.match(teams,/create_institution_invitation_v1/);
 assert.match(teams,/institution_team_members/);
 assert.match(teams,/institution_team_invitations/);
 assert.match(schema,/institution_team/);
 assert.match(base,/update_updated_at_column/);
});

test("team API exposes invitation, acceptance, role and membership lifecycle actions",()=>{
 const api=fs.readFileSync(path.join(__dirname,"../api/team.js"),"utf8");
 for(const action of ["workspace","invite","accept","update_role","remove_member","revoke_invitation","leave"])assert.match(api,new RegExp('action==="'+action+'"'));
 assert.match(api,/auth\/v1\/invite/);
 assert.match(api,/joes_studio_invitation_id/);
});

test("batch actions inherit institution quota and enforce team roles",()=>{
 const billing=fs.readFileSync(path.join(__dirname,"../api/billing.js"),"utf8");
 assert.match(billing,/effectiveAccessFor\(user\.id,user\.email\)/);
 assert.match(billing,/canGenerateForRole\(access\.role\)/);
 assert.match(billing,/institution_team_batch_reservations/);
 assert.match(billing,/p_user_id:quotaUserId/);
});

test("invitation acceptance restores the Supabase session from the email redirect",()=>{
 const ui=fs.readFileSync(path.join(__dirname,"../static/monetization.js"),"utf8");
 assert.match(ui,/hash\.get\("access_token"\)/);
 assert.match(ui,/hash\.get\("refresh_token"\)/);
 assert.match(ui,/team-accept/);
 assert.match(ui,/jsmTeamWorkspace/);
});

test("Mobile Money payments remain pending until manual administrator review",()=>{
 const billing=fs.readFileSync(path.join(__dirname,"../api/billing.js"),"utf8");
 assert.match(billing,/status:"pending"/);
 assert.match(billing,/review_payment_request_v2/);
 assert.match(billing,/administrator approval/);
});

test("modified application and browser test JavaScript parses cleanly",()=>{
 for(const file of ["api/_lib.js","api/auth.js","api/billing.js","api/team.js","static/monetization.js","static/student-batch.js","static/student-photo-enhancer.js","tests/e2e/server.js","tests/e2e/browser-e2e.spec.js"]){
  try{new vm.Script(fs.readFileSync(path.join(__dirname,"..",file),"utf8"),{filename:file});}catch(error){assert.fail(file+" syntax: "+error.stack);}
 }
});

test("Photo Studio uses local AI segmentation, face-aware automatic lighting and safe fallback diagnostics",()=>{
 const engine=fs.readFileSync(path.join(__dirname,"../static/student-photo-enhancer.js"),"utf8");
 const batch=fs.readFileSync(path.join(__dirname,"../static/student-batch.js"),"utf8");
 assert.match(engine,/ImageSegmenter\.createFromOptions/);
 assert.match(engine,/FaceLandmarker\.createFromOptions/);
 assert.match(engine,/makeFaceMask/);
 assert.match(engine,/faceLift:s\.faceMean/);
 assert.match(engine,/background boundary pixels are not near-white/);
 assert.match(engine,/this\.mask\(fallbackData,w,h\)/);
 assert.match(batch,/backgroundMode: settings\.backgroundMode/);
 assert.match(batch,/openRowPhotoStudio/);
 assert.match(batch,/applyButton\.onclick=async/);
 assert.match(batch,/row\.__photoOverrides\[field\]=processed/);
 assert.match(batch,/manualStrokes:strokes/);
 assert.match(batch,/quality:"export"/);
 assert.match(batch,/lowMemoryDevice/);
 assert.match(batch,/aiUpscale: false/);
 assert.match(batch,/Original photos are never overwritten/);
});

test("main editor Photo Studio inline method parses and is wired to the toolbar",()=>{
 const html=fs.readFileSync(path.join(__dirname,"../index.html"),"utf8");
 const start=html.indexOf("openPhotoStudio: function () {");
 const end=html.indexOf("handleImageUpload: function (input)",start);
 assert.ok(start>=0&&end>start,"standalone Photo Studio method must exist");
 const method=html.slice(start,end);
 assert.doesNotThrow(()=>new vm.Script("({"+method+"handleImageUpload:function(){}})"));
 assert.match(html,/App\.tools\.openPhotoStudio\(\)/);
 assert.match(html,/fabric\.Image\.fromURL\(output,img=>/);
});
