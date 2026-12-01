import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import React from "react";
import renderer from "react-test-renderer";
import { renderToStaticMarkup } from "react-dom/server";
import { fixture, ids, load } from "./helpers/solution-brief-fixture.mjs";
const model=load("lib/solutionBrief.ts"), audience=load("lib/presentationAudience.ts");
const plain=value=>JSON.parse(JSON.stringify(value));
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
async function post(f,body) {const response=await f.route("app/api/solution-briefs/route.ts").POST(f.req({organisationId:ids.org,...body}));return {status:response.status,body:await response.json()};}
async function prepared(f) {
  const created=await post(f,{action:"create",requestId:ids.request});assert.equal(created.status,200);
  return created.body.brief;
}
async function approved(f) {
  const b=await prepared(f);const r=await post(f,{action:"approve",id:b.id,version:b.version,recommendation:{...b.recommendation,outcomes:"Recognise pressure and agree practical supportive actions"}});assert.equal(r.status,200);return r.body.brief;
}
test("migration changes zero existing source rows and browser roles cannot access request/resource/brief tables or RPCs",async()=>{
 const f=await fixture();try {
  const before=await f.sql.query("select to_jsonb(p)-'organisation_id'-'submission_payload' as row from proposal_requests p order by id");assert.deepEqual(before.rows.map(r=>r.row),f.original);
  for(const role of ["anon","authenticated"]){
   await f.sql.exec(`set role ${role}`);
   for(const table of ["proposal_requests","solution_briefs","resource_library"]) await assert.rejects(f.sql.query(`select * from ${table}`),/permission denied/);
   await assert.rejects(f.sql.query("select create_solution_brief($1,$2,$3,'{}')",[ids.org,ids.request,ids.user]),/permission denied/);
   await f.sql.exec("reset role");
  }
  await f.sql.exec("set role service_role");await f.sql.query("select * from solution_briefs");await f.sql.exec("reset role");
 }finally{await f.close();}
});
test("facts remain unchanged; interpretation, missing fields and pricing are separate",async()=>{
 const f=await fixture();try{
  const source=(await f.sql.query("select to_jsonb(p) as row from proposal_requests p where id=$1",[ids.request])).rows[0].row;
  const b=await prepared(f);assert.equal(b.source_request_id,ids.request);assert.deepEqual(b.source_snapshot,source);assert.equal(b.recommendation.sessions,1);
  assert.ok(model.missingBriefInformation(source).includes("Intended outcomes"));assert.match(b.recommendation.commercial,/human review/);
  const edit=await post(f,{action:"save",id:b.id,version:b.version,recommendation:{...b.recommendation,understoodNeed:"Reviewer interpretation",commercial:"Internal estimate requires commercial approval"}});assert.equal(edit.status,200);
  assert.deepEqual((await f.sql.query("select to_jsonb(p) as row from proposal_requests p where id=$1",[ids.request])).rows[0].row,source);
  const again=await prepared(f);assert.equal(again.id,b.id);assert.deepEqual(again.source_snapshot,source);
 }finally{await f.close();}
});
test("tenant and role checks deny anonymous, foreign, ambiguous and viewer writes before generation",async()=>{
 const f=await fixture();try{
  f.user(null);assert.equal((await post(f,{action:"create",requestId:ids.request})).status,401);f.user(ids.user);
  assert.equal((await post(f,{action:"create",requestId:ids.foreign})).status,404);
  assert.equal((await post(f,{action:"create",requestId:ids.foreign,organisationId:ids.other})).status,403);
  await f.sql.query("update organisation_members set role='viewer'");assert.equal((await post(f,{action:"create",requestId:ids.request})).status,403);
  assert.equal(f.generation.length,0);
  await f.sql.query("insert into organisation_members values ($1,$2,'owner')",[ids.other,ids.user]);
  const response=await f.route("app/api/solution-briefs/route.ts").GET(f.req(null,"GET",`/api/solution-briefs?requestId=${ids.request}`));assert.equal(response.status,400);
 }finally{await f.close();}
});
test("approval validates essential fields and stale updates cannot overwrite reviewed recommendations",async()=>{
 const f=await fixture();try{
  const b=await prepared(f);
  assert.equal((await post(f,{action:"approve",id:b.id,version:b.version,recommendation:b.recommendation})).status,400);
  assert.equal((await post(f,{action:"generate",id:b.id,version:b.version})).status,400);
  const saved=await post(f,{action:"save",id:b.id,version:b.version,recommendation:b.recommendation});assert.equal(saved.status,200);
  assert.equal((await post(f,{action:"approve",id:b.id,version:b.version,recommendation:{...b.recommendation,outcomes:"Useful"}})).status,409);
 }finally{await f.close();}
});
test("approved brief uses the existing generator once, preserves request and links exactly one editable presentation",async()=>{
 const f=await fixture();try{
  const source=plain((await f.sql.query("select * from proposal_requests where id=$1",[ids.request])).rows[0]);const b=await approved(f);
  const result=await post(f,{action:"generate",id:b.id,version:b.version});assert.equal(result.status,200,JSON.stringify(result.body));
  const again=await post(f,{action:"generate",id:b.id,version:b.version});assert.equal(again.body.resourceId,result.body.resourceId);assert.equal(f.generation.length,1);
  const resources=(await f.sql.query("select * from resource_library")).rows;assert.equal(resources.length,1);assert.equal(resources[0].source_solution_brief_id,b.id);
  assert.deepEqual(plain((await f.sql.query("select * from proposal_requests where id=$1",[ids.request])).rows[0]),source);
  assert.equal(resources[0].content.slides.length,8);assert.deepEqual(resources[0].content.slides.map(s=>s.layout),["hero","divider","framework","evidence","framework","exercise","reflection","summary"]);
  assert.equal(resources[0].content.slides[3].slide_title,"Evidence to collect");
  const prompt=JSON.stringify(f.generation[0]);assert.match(prompt,/45 minutes/);assert.match(prompt,/in_person/);assert.match(prompt,/Nursing-home managers/);assert.doesNotMatch(prompt,/controlled.*@|commercial approval/i);
  const linked=(await f.sql.query("select * from solution_briefs where id=$1",[b.id])).rows[0];assert.equal(linked.presentation_resource_id,resources[0].id);
  const get=f.route("app/api/resource-library/route.ts").GET;const res=await get(f.req(null,"GET",`/api/resource-library?organisationId=${ids.org}`));assert.equal(res.status,200);assert.equal((await res.json()).resources[0].id,resources[0].id);
 }finally{await f.close();}
});
test("concurrent generation claim prevents duplicate AI calls and resource inserts",async()=>{
 const f=await fixture();try{
  const b=await approved(f);let release;f.pauseAI(new Promise(resolve=>release=resolve));
  const first=post(f,{action:"generate",id:b.id,version:b.version});while(!f.generation.length) await new Promise(resolve=>setTimeout(resolve,5));
  const second=await post(f,{action:"generate",id:b.id,version:b.version});assert.equal(second.status,409);release();assert.equal((await first).status,200);
  assert.equal(f.generation.length,1);assert.equal((await f.sql.query("select count(*)::int as n from resource_library")).rows[0].n,1);
 }finally{await f.close();}
});
test("failed generation releases its claim and a deliberate retry succeeds",async()=>{
 const f=await fixture();try{
  const b=await approved(f);f.failAI(true);assert.equal((await post(f,{action:"generate",id:b.id,version:b.version})).status,500);
  assert.equal((await f.sql.query("select generation_token from solution_briefs")).rows[0].generation_token,null);
  f.failAI(false);assert.equal((await post(f,{action:"generate",id:b.id,version:b.version})).status,200);
 }finally{await f.close();}
});
test("audience endpoint and renderer projection exclude every private field and foreign resources",async()=>{
 const f=await fixture();try{
  const b=await approved(f);const generated=await post(f,{action:"generate",id:b.id,version:b.version});
  const route=f.route("app/api/resources/[id]/route.ts");const response=await route.GET(f.req(null,"GET",`/api/resources/${generated.body.resourceId}?organisationId=${ids.org}&view=audience`));
  const text=JSON.stringify(await response.json());assert.equal(response.status,200);assert.doesNotMatch(text,/PRIVATE|speaker_notes|source_snapshot|source_request|approved_by|commercial|image_prompt|slide_goal/);
  assert.match(text,/Recognise workload pressure/);
  const denied=await route.GET(f.req(null,"GET",`/api/resources/${generated.body.resourceId}?organisationId=${ids.other}&view=audience`));assert.equal(denied.status,403);
  const unknown=audience.audienceSlide({slide_title:"Public",bullets:["Visible"],speaker_notes:"SECRET",new_private_field:"SECRET"});assert.doesNotMatch(JSON.stringify(unknown),/SECRET/);
 }finally{await f.close();}
});
test("resource CRUD retains standalone creation and rejects foreign sequence/resource writes",async()=>{
 const f=await fixture();try{
  const route=f.route("app/api/resource-library/route.ts");
  const response=await route.POST(f.req({organisationId:ids.org,title:"Standalone",resource_type:"presentation",content:{slides:[{slide_title:"Editable",bullets:["one"],speaker_notes:"private"}]}}));assert.equal(response.status,200);const resource=(await response.json()).resource;
  const denied=await route.PATCH(f.req({organisationId:ids.other,resourceId:resource.id,title:"Intrusion"},"PATCH"));assert.equal(denied.status,403);
  const noRecord=await route.PATCH(f.req({organisationId:ids.org,resourceId:ids.foreign,title:"Intrusion"},"PATCH"));assert.equal(noRecord.status,404);
  const sequence=await route.POST(f.req({organisationId:ids.org,sequenceId:ids.foreign,title:"No",resource_type:"guide"}));assert.equal(sequence.status,403);
 }finally{await f.close();}
});
test("presentation windows cannot hydrate private resources from browser caches or storage events",()=>{
 for(const path of ["present","presenter"]){const code=fs.readFileSync(`app/dashboard/resources/${path}/[id]/page.tsx`,"utf8");assert.doesNotMatch(code,/resourceCacheKey|readCachedResource/);assert.match(code,/\/api\/resources\//);}
 const main=fs.readFileSync("app/dashboard/resources/page.tsx","utf8");const client=main.slice(main.indexOf("async function downloadClientPack"),main.indexOf("async function downloadCoursePack"));assert.doesNotMatch(client,/item\?\.speaker_notes/);assert.match(client,/slides\.map\(audienceSlide\)/);
});
test("source snapshot is immutable and unassigned legacy requests cannot be claimed by ID",async()=>{
 const f=await fixture();try{
  const b=await prepared(f);
  await assert.rejects(f.sql.query("update solution_briefs set source_snapshot='{}' where id=$1",[b.id]),/immutable/);
  await f.sql.query("update proposal_requests set organisation_id=null where id=$1",[ids.foreign]);
  assert.equal((await post(f,{action:"create",requestId:ids.foreign})).status,404);
  const constraints=await f.sql.query("select has_function_privilege('anon', 'complete_solution_presentation(uuid,uuid,uuid,jsonb)', 'execute') as allowed");assert.equal(constraints.rows[0].allowed,false);
 }finally{await f.close();}
});
test("public intake binds only to its explicit server owner and request dashboard is tenant scoped",async()=>{
 const f=await fixture();try{
  const route=f.route("app/api/proposal-requests/route.ts");f.user(null);
  const created=await route.POST(f.req({organisationId:ids.other,workshop_title:"Controlled intake",audience:"Managers",notes:"Original submission"}));assert.equal(created.status,200);
  const stored=(await f.sql.query("select * from proposal_requests where workshop_title='Controlled intake'")).rows[0];assert.equal(stored.organisation_id,ids.org);assert.equal(stored.notes,"Original submission");assert.deepEqual(stored.submission_payload,{organisationId:ids.other,workshop_title:"Controlled intake",audience:"Managers",notes:"Original submission"});
  assert.equal((await route.GET(f.req(null,"GET","/api/proposal-requests"))).status,401);f.user(ids.user);
  const visible=await route.GET(f.req(null,"GET",`/api/proposal-requests?organisationId=${ids.org}`));assert.doesNotMatch(JSON.stringify(await visible.json()),/PRIVATE OTHER TENANT/);
  const denied=await route.PATCH(f.req({organisationId:ids.org,id:ids.foreign,status:"accepted"},"PATCH"));assert.equal(denied.status,404);
 }finally{await f.close();}
});
test("proposal statuses use canonical API values and unsupported UI statuses are rejected",async()=>{
 const f=await fixture();try{
  const route=f.route("app/api/proposal-requests/route.ts");
  const current=async()=> (await f.sql.query("select status from proposal_requests where id=$1",[ids.request])).rows[0].status;
  assert.equal(await current(),"pending");
  for(const status of ["in_progress","proposal_sent","accepted"]){
   const response=await route.PATCH(f.req({id:ids.request,status},"PATCH"));assert.equal(response.status,200);
   assert.equal(await current(),status);
  }
  for(const status of ["in progress","proposal sent","delivered","complete"]){
   const before=await current();const response=await route.PATCH(f.req({id:ids.request,status},"PATCH"));
   assert.equal(response.status,400);assert.match((await response.json()).error,/Unsupported request status/);assert.equal(await current(),before);
  }
  const page=fs.readFileSync("app/dashboard/proposal-requests/page.tsx","utf8");
  assert.match(page,/updateRequestStatus\(item\.id, "in_progress"\)/);assert.match(page,/updateRequestStatus\(item\.id, "proposal_sent"\)/);
  assert.doesNotMatch(page,/updateRequestStatus\(item\.id, "delivered"\)/);
 }finally{await f.close();}
});
test("Root Recommended, Special Interest and legacy requests stay explicitly classified",()=>{
 const root={id:ids.request,organisation_id:ids.org,source:"root-health-v2",submission_payload:{source:"root-health-v2",initiative_key:"recovery-reset",recommendation_reason:"Aggregated evidence-led recommendation",expected_outcome:"Support recovery awareness",workshop_title:"Recovery workshop"}};
 const special={id:ids.request,organisation_id:ids.org,source:"root-health-v2-special-interest",submission_payload:{source:"root-health-v2-special-interest",initiative_key:"employer-special-interest",initiative:"Employer-requested Special Interest Presentation",workshop_title:"Workplace conflict and healthier conversations"}};
 const legacy={id:ids.request,organisation_id:ids.org,source:"root-health-v2",submission_payload:{source:"root-health-v2",workshop_title:"Old presentation request"}};
 assert.equal(model.classifyProposalRequest(root),"root_recommended");
 assert.equal(model.classifyProposalRequest(special),"special_interest");
 assert.equal(model.classifyProposalRequest(legacy),"legacy");
 assert.equal(model.proposalOriginLabel(model.classifyProposalRequest(legacy)),"Legacy / unclassified");
});
test("Solution Brief labels distinguish Root Recommended from employer-requested Special Interest after loading saved snapshots",async()=>{
 const makePage=origin=>{
  const source=origin==="special_interest"
   ?{id:ids.request,organisation_id:ids.org,source:"root-health-v2-special-interest",submission_payload:{source:"root-health-v2-special-interest",initiative_key:"employer-special-interest",initiative:"Employer-requested Special Interest Presentation",workshop_title:"Workplace conflict",desired_outcomes:"Healthier conversations"}}
   :{id:ids.request,organisation_id:ids.org,source:"root-health-v2",submission_payload:{source:"root-health-v2",initiative_key:"recovery-reset",recommendation_reason:"Aggregated evidence-led recommendation",expected_outcome:"Support recovery awareness",workshop_title:"Recovery workshop"}};
  const brief={id:ids.request,organisation_id:ids.org,source_request_id:ids.request,source_snapshot:source,recommendation:{...model.proposeSolutionBrief(source),audience:"Managers",outcomes:"Healthier conversations",format:"Online"},status:"draft",version:1,presentation_resource_id:null};
  const Page=load("app/dashboard/solution-briefs/page.tsx",{"@/lib/tenantFetch":{tenantFetch:async()=>Response.json({brief})}},{window:{location:{search:`?requestId=${ids.request}&organisationId=${ids.org}`}}}).default;
  return {Page,brief};
 };
 for(const [kind,label,forbidden] of [["special_interest","Proposed presentation approach","What Root recommends"],["root_recommended","Root evidence-led recommendation","Proposed presentation approach"]]){
  const {Page}=makePage(kind);let tree;await renderer.act(async()=>{tree=renderer.create(React.createElement(Page));});
  const text=JSON.stringify(tree.toJSON());assert.ok(text.includes(label));assert.ok(!text.includes(forbidden));await renderer.act(async()=>tree.unmount());
 }
});
test("unconfirmed request placeholders cannot pass human approval into presentation generation",async()=>{
 const f=await fixture();try{
  const payload={source:"root-health-v2-special-interest",initiative_key:"employer-special-interest",initiative:"Employer-requested Special Interest Presentation",notes:"No evidence-based recommendation is supplied."};
  await f.sql.query("update proposal_requests set submission_payload=$1,source=$2 where id=$3",[JSON.stringify(payload),payload.source,ids.request]);
  const brief=await prepared(f);
  const approvedResult=await post(f,{action:"approve",id:brief.id,version:brief.version,recommendation:brief.recommendation});
  assert.equal(approvedResult.status,400);assert.ok(approvedResult.body.error);
  assert.equal((await f.sql.query("select status from solution_briefs where id=$1",[brief.id])).rows[0].status,"draft");
  assert.equal((await post(f,{action:"generate",id:brief.id,version:brief.version})).status,400);
  assert.equal(f.generation.length,0);
 }finally{await f.close();}
});
test("HR-submitted subject, outcomes, audience and delivery requirements survive into the immutable brief source and generation input",async()=>{
 const f=await fixture();try{
  const payload={source:"root-health-v2-special-interest",initiative_key:"employer-special-interest",initiative:"Employer-requested Special Interest Presentation",workshop_title:"Workplace conflict and healthier conversations",client_organisation:"Controlled Learning",contact_name:"Controlled HR requester",contact_email:"hr@example.test",desired_outcomes:"Healthier conversations",expected_outcome:"Healthier conversations",audience:"Managers",duration:"60 minutes",delivery_format:"In person",delivery_preference:"Presentation development and delivery",location:"Leeds",hr_additional_notes:"Avoid case-specific examples",wants_discussion:false,measurement_requirements:"Workshop feedback is separate from wellbeing outcomes.",notes:"REQUEST TYPE: EMPLOYER-REQUESTED SPECIAL INTEREST PRESENTATION — NOT A ROOT DATA-LED RECOMMENDATION"};
  await f.sql.query("update proposal_requests set workshop_title=$1,audience=$2,duration=$3,delivery_format=$4,delivery_preference=$5,location=$6,wants_discussion=$7,submission_payload=$8,source=$9 where id=$10",[payload.workshop_title,payload.audience,payload.duration,payload.delivery_format,payload.delivery_preference,payload.location,payload.wants_discussion,JSON.stringify(payload),payload.source,ids.request]);
  const brief=await prepared(f);assert.equal(model.classifyProposalRequest(brief.source_snapshot),"special_interest");
  assert.equal(model.requestFact(brief.source_snapshot,"workshop_title"),payload.workshop_title);
  assert.equal(model.requestFact(brief.source_snapshot,"desired_outcomes"),payload.desired_outcomes);
  assert.equal(model.requestFact(brief.source_snapshot,"hr_additional_notes"),payload.hr_additional_notes);
  assert.equal(model.requestFact(brief.source_snapshot,"wants_discussion"),"No");
  assert.equal(brief.recommendation.audience,payload.audience);assert.equal(brief.recommendation.duration,payload.duration);assert.equal(brief.recommendation.format,payload.delivery_format);
  const approvedResult=await post(f,{action:"approve",id:brief.id,version:brief.version,recommendation:brief.recommendation});assert.equal(approvedResult.status,200);
  const result=await post(f,{action:"generate",id:brief.id,version:approvedResult.body.brief.version});assert.equal(result.status,200);
  const input=JSON.stringify(f.generation[0]);
  for(const required of ["not a Root data-led recommendation","aspirations, not established results",payload.workshop_title,payload.delivery_preference,payload.location,payload.hr_additional_notes,"Specialist discussion requested: No"]) assert.ok(input.includes(required),`missing generation context: ${required}`);
 assert.match(input,/do not invent workforce statistics/i);
  const saved=(await f.sql.query("select source_snapshot from solution_briefs where id=$1",[brief.id])).rows[0].source_snapshot;
  assert.deepEqual(saved.submission_payload,payload);
 }finally{await f.close();}
});
test("interrupted claims allow deliberate recovery after ten minutes; old token cannot save a second resource",async()=>{
 const f=await fixture();try{
  const b=await approved(f), token=ids.foreign;
  await f.sql.query("update solution_briefs set generation_token=$1,generation_started_at=now()-interval '11 minutes' where id=$2",[token,b.id]);
  assert.equal((await post(f,{action:"generate",id:b.id,version:b.version})).status,200);
  const complete=await f.db.rpc("complete_solution_presentation",{p_org:ids.org,p_brief:b.id,p_token:token,p_content:{slides:[]}});assert.equal(complete.error,null);
  assert.equal((await f.sql.query("select count(*)::int as n from resource_library")).rows[0].n,1);
 }finally{await f.close();}
});
test("raw submission facts override intake defaults without changing the original payload",()=>{
 const source={id:ids.request,organisation_id:ids.org,workshop_title:"Recovery & Resilience Workshop",initiative:"Recovery Reset Month",submission_payload:{notes:"Actual request",audience:"Managers",timing:"November",desired_outcomes:"Support practical prevention",client_organisation:"Controlled client"}};
 const before=JSON.stringify(source);const proposed=model.proposeSolutionBrief(source);
 assert.equal(model.requestFact(source,"workshop_title"),"");assert.match(proposed.intervention,/Subject not recorded/);assert.equal(proposed.outcomes,"Support practical prevention");assert.equal(model.requestFact(source,"timing"),"November");assert.equal(JSON.stringify(source),before);
});
test("rendered audience layouts never include private presenter text or new internal fields",()=>{
 const Slide=load("app/dashboard/resources/SolutionSlide.tsx").default;
 for(const layout of ["hero","divider","framework","evidence","exercise","reflection","summary"]){
  const html=renderToStaticMarkup(React.createElement(Slide,{slide:{slide_title:"Public topic",layout,bullets:["Visible audience content"],speaker_notes:"PRIVATE SCRIPT",internal_notes:"PRIVATE INTERNAL",facilitation:"PRIVATE PROMPT"}}));
  assert.match(html,/Visible audience content/);assert.doesNotMatch(html,/PRIVATE/);assert.match(html,new RegExp(`solution-slide-${layout}`));
 }
});
test("review UI blocks dirty generation, shows server errors and recovers to the linked resource",async()=>{
 let brief={id:ids.request,organisation_id:ids.org,source_request_id:ids.request,source_snapshot:{id:ids.request,organisation_id:ids.org,audience:"Managers",notes:"Submitted need"},recommendation:{...plain(model.proposeSolutionBrief({id:ids.request,organisation_id:ids.org})),audience:"Managers",outcomes:"Recognise pressure",format:"Online"},status:"approved",version:2,presentation_resource_id:null};
 let fail=true;const actions=[];
 const Page=load("app/dashboard/solution-briefs/page.tsx",{"@/lib/tenantFetch":{tenantFetch:async(_url,options)=>{
  if(!options?.method)return Response.json({brief});const body=JSON.parse(options.body);actions.push(body.action);
  if(body.action==="generate"){if(fail)return Response.json({error:"Controlled generation failure"},{status:503});brief={...brief,version:brief.version+1,presentation_resource_id:ids.foreign};return Response.json({resourceId:ids.foreign});}
  brief={...brief,recommendation:body.recommendation,status:body.action==="approve"?"approved":"draft",version:brief.version+1};return Response.json({brief});
 }}},{window:{location:{search:`?requestId=${ids.request}&organisationId=${ids.org}`}}}).default;
 let tree;await renderer.act(async()=>{tree=renderer.create(React.createElement(Page));});
 const button=name=>tree.root.findAllByType("button").find(n=>n.children.join("")===name),generate=()=>button("Create presentation · uses AI allowance");
 assert.equal(generate().props.disabled,false);
 const outcome=tree.root.findAllByType("textarea").find(n=>n.props.value==="Recognise pressure");
 await renderer.act(async()=>outcome.props.onChange({target:{value:"Reviewed learning outcome"}}));assert.equal(generate().props.disabled,true);
 await renderer.act(async()=>button("Approve brief").props.onClick());assert.equal(generate().props.disabled,false);
 await renderer.act(async()=>generate().props.onClick());assert.match(JSON.stringify(tree.toJSON()),/Controlled generation failure/);assert.ok(tree.root.findAll(n=>n.props.role==="alert").length);
 fail=false;await renderer.act(async()=>generate().props.onClick());assert.match(JSON.stringify(tree.toJSON()),/Open in Resources/);assert.match(JSON.stringify(tree.toJSON()),/Submitted need/);
 assert.deepEqual(actions,["approve","generate","generate"]);await renderer.act(async()=>tree.unmount());
});
