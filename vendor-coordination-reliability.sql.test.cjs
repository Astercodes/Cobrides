const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{randomUUID:uuid}=require('node:crypto');
test('Feature16 coordination reliability with real SQL and synthetic accounts',{skip:!process.env.CB_PGLITE_PATH},async t=>{
 const {db,ids,project,q,one,as}=await require('./payments-browser-fixture.cjs')();
 try{
 await db.exec('reset role');
 await db.exec('create table if not exists storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[])');
 for(const f of ['vendor-coordination','vendor-deliverables','vendor-notifications'])await db.exec(fs.readFileSync('supabase/'+f+'.sql','utf8'));
 await db.exec(fs.readFileSync('supabase/vendor-coordination-reliability.sql','utf8'));
 await db.exec(fs.readFileSync('supabase/vendor-coordination-reliability.sql','utf8'));
 await as(0);
 const call=async(name,args)=>(await one('select public.'+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') v',args)).v;
 const vendor=await call('cb_save_shared_vendor',[project.id,null,uuid(),'vc-reliability',0,'QA production team',{},[ids[2]],false]);
 const base={title:'Reception setup',kind:'Setup',assignedTo:ids[2],due:'2030-01-01',timeWindow:'07:00–09:00 WAT',location:'Lagos reception hall',instructions:'Install before guests arrive.\nẸ káàbọ̀ · أهلاً',status:'To do',progressNote:''};
 const save=(data=base,id=null,revision=0,key=uuid())=>call('cb_save_vendor_work',[vendor.id,id,revision,key,data]);
 const list=()=>call('cb_vendor_coordination',[vendor.id]);
 let work;
 await t.test('VC-001 signed-out database role cannot read coordination or submission RPCs',async()=>{await db.exec('reset role;set role anon');await assert.rejects(list(),/permission denied/);await assert.rejects(call('cb_vendor_deliverables',[uuid()]),/permission denied/);await as(0);});
 await t.test('VC-002 VC-005 VC-008 VC-009 VC-012 VC-013 empty board and all work types preserve multilingual instructions',async()=>{
 assert.equal((await list()).items.length,0);
 for(const kind of ['Deliverable','Setup','Rehearsal','Logistics','Issue']){const row=await save({...base,kind,assignedTo:''});assert.equal(row.kind,kind);assert.equal(row.assigned_to,null);assert.equal(row.instructions,base.instructions);}
 await as(1);assert.equal((await list()).manager,true);work=await save();await as(0);
 });
 await t.test('VC-010 required titles reject Unicode-only whitespace',async()=>{for(const title of ['', ' ', '\t\n', '\u00a0\u2003'])await assert.rejects(save({...base,title}),/title/i);});
 await t.test('VC-011 field lengths and JSON text types reject overflow without truncation',async()=>{
 for(const [field,length] of [['title',200],['timeWindow',200],['location',500],['instructions',3000],['progressNote',3000]]){
 const row=await save({...base,[field]:'a'.repeat(length)});assert.equal(row[field==='timeWindow'?'time_window':field==='progressNote'?'progress_note':field].length,length);
 await assert.rejects(save({...base,[field]:'a'.repeat(length+1)}));
 await assert.rejects(save({...base,[field]:123}),/text/);
 }
 await assert.rejects(save({...base,unexpected:'forged'}),/fields/);
 });
 await t.test('VC-014 VC-084 exact creation retries reuse one row and altered retries conflict',async()=>{const key=uuid(),a=await save(base,null,0,key),b=await save(base,null,0,key);assert.equal(a.id,b.id);await assert.rejects(save({...base,title:'Changed'},null,0,key),e=>e.code==='PT409');});
 await t.test('VC-011 initial revision is explicitly zero',async()=>{await assert.rejects(save(base,null,null),/revision/i);await assert.rejects(save(base,null,99),/revision/i);});
 await t.test('VC-003 VC-004 VC-016 VC-018 VC-019 VC-025 scoped assignment does not grant management or guessed-ID access',async()=>{
 const privateWork=await save({...base,assignedTo:ids[1],title:'Manager-only preparation'});
 await as(2);const rows=(await list()).items;assert(rows.some(r=>r.id===work.id));assert(!rows.some(r=>r.id===privateWork.id));assert.equal((await list()).people.length,0);await assert.rejects(save(),/Planning access/);
 await assert.rejects(call('cb_update_vendor_progress',[privateWork.id,privateWork.revision,uuid(),'Ready','Ready']),/access/i);
 await as(0);await assert.rejects(save({...base,assignedTo:ids[3]}),/accepted teammate/);
 });
 await t.test('VC-026 VC-029 VC-031 VC-034 valid progress and exact retries preserve one history entry',async()=>{
 await as(2);for(const status of ['In progress','Blocked','Ready','Complete']){const key=uuid(),args=[work.id,work.revision,key,status,'Recorded service update'];const row=await call('cb_update_vendor_progress',args);assert.equal(row.status,status);assert.equal((await call('cb_update_vendor_progress',args)).revision,row.revision);work=row;}
 await as(0);const row=(await list()).items.find(r=>r.id===work.id);assert.equal(row.history.length,5);
 });
 await t.test('VC-027 VC-028 VC-032 blank blocker/completion/cancellation notes include Unicode whitespace',async()=>{
 await as(0);for(const status of ['Blocked','Complete','Cancelled'])for(const note of ['', '\t\n', '\u00a0'])await assert.rejects(save({...base,status,progressNote:note}),/note/i);
 const fresh=await save();await as(2);for(const status of ['Blocked','Complete'])for(const note of ['', '\t\n', '\u2003'])await assert.rejects(call('cb_update_vendor_progress',[fresh.id,fresh.revision,uuid(),status,note]),/explain/i);await as(0);
 });
 await t.test('VC-033 terminal work cannot be reopened by assigned non-manager',async()=>{await as(2);await assert.rejects(call('cb_update_vendor_progress',[work.id,work.revision,uuid(),'In progress','Reopen']),/reopen/);await as(0);work=await save({...base,status:'In progress'},work.id,work.revision);});
 await t.test('VC-021 VC-022 reassignment immediately removes mutation and list access',async()=>{work=await save({...base,assignedTo:ids[1]},work.id,work.revision);await as(2);assert(!(await list()).items.some(r=>r.id===work.id));await assert.rejects(call('cb_update_vendor_progress',[work.id,work.revision,uuid(),'Ready','Ready']),/access/i);await as(0);});
 await t.test('VC-006 VC-017 VC-020 VC-025 VC-087 two assigned vendors stay isolated across wedding/vendor identifiers',async()=>{
 const invitation=await one("insert into public.cb_invites(project_id,email,role,created_by) values($1,'other@example.com','friend',$2) returning token",[project.id,ids[0]]);await as(3);await q('select public.cb_accept_invite($1)',[invitation.token]);await as(0);
 const second=await call('cb_save_shared_vendor',[project.id,null,uuid(),'vc-other',0,'Other reception supplier',{},[ids[3]],false]);
 const secondWork=await call('cb_save_vendor_work',[second.id,null,0,uuid(),{...base,assignedTo:ids[3],title:'Different vendor assignment'}]);
 await as(2);await assert.rejects(call('cb_vendor_coordination',[second.id]),/access/i);await assert.rejects(call('cb_vendor_deliverables',[secondWork.id]),/access/i);await as(3);assert.equal((await call('cb_vendor_coordination',[second.id])).items.length,1);await assert.rejects(list(),/access/i);await as(0);
 const other=await one("select * from public.cb_create_wedding_project('vc-other-wedding','Other wedding','{}',0,'USD')");const otherVendor=await call('cb_save_shared_vendor',[other.id,null,uuid(),'other-vendor',0,'Other wedding vendor',{},[],false]);
 await assert.rejects(call('cb_save_vendor_work',[otherVendor.id,null,0,uuid(),{...base,assignedTo:ids[2]}]),/accepted teammate/);
 await assert.rejects(call('cb_save_vendor_work',[otherVendor.id,work.id,work.revision,uuid(),{...base,assignedTo:''}]),/unavailable/);
 });
 await t.test('VC-024 display-name changes preserve authenticated assignment identity',async()=>{const row=await save();await db.exec('reset role');await q("insert into public.cb_profiles(user_id,full_name,account_type) values($1,'Updated supplier name','bride') on conflict(user_id) do update set full_name=excluded.full_name",[ids[2]]);await as(0);assert.equal((await list()).items.find(r=>r.id===row.id).assigned_to,ids[2]);assert.equal((await list()).people.find(r=>r.id===ids[2]).name,'Updated supplier name');});
 await t.test('VC-030 progress requests preserve instructions and assignment',async()=>{const row=await save();await as(2);const updated=await call('cb_update_vendor_progress',[row.id,row.revision,uuid(),'Ready','Ready for planner']);assert.equal(updated.instructions,row.instructions);assert.equal(updated.vendor_id,row.vendor_id);assert.equal(updated.assigned_to,row.assigned_to);await assert.rejects(save({...base,instructions:'Forged replacement'},row.id,updated.revision),/Planning access/);await as(0);});
 await t.test('VC-037 dates reject impossible/non-ISO values and scheduling fields must remain bounded text',async()=>{for(const due of ['2030-02-30','01/12/2030','yesterday'])await assert.rejects(save({...base,due}));await assert.rejects(save({...base,timeWindow:{start:'07:00'}}),/text/);});
 await t.test('VC-039 VC-040 VC-041 VC-042 VC-043 coordination schedules are independent recorded instructions, not automatic calendar or transport actions',async()=>{
 const row=await save({...base,title:'Venue access at 7 a.m.',timeWindow:'07:00 Africa/Lagos · free-text instructions'});
 await db.exec('reset role');const before=(await one('select count(*)::int n from net.test_requests')).n;await as(0);
 const event=await one("select * from public.cb_save_project_event($1,'vc-calendar',0,'Reception',$2,'team')",[project.id,{date:'2030-01-01'}]);await q("select * from public.cb_save_project_event($1,'vc-calendar',$2,'Reception',$3,'team')",[project.id,event.revision,{date:'2031-01-01'}]);
 assert.equal((await list()).items.find(w=>w.id===row.id).due_date,'2030-01-01');await db.exec('reset role');assert.equal((await one('select count(*)::int n from net.test_requests')).n,before);await as(0);
 const blocked=await call('cb_update_vendor_progress',[row.id,row.revision,uuid(),'Blocked','Venue access delayed']);assert.equal(blocked.time_window,row.time_window);assert.equal(blocked.status,'Blocked');assert.equal((await list()).items.find(w=>w.id===work.id).revision,work.revision);
 });
 let delivery;
 const object=async(name='proof',mime='application/pdf',size=100)=>{const p=ids[2]+'/'+name;await db.exec('reset role');await q("insert into storage.objects(bucket_id,name,metadata) values('cb-vendor-deliverables',$1,$2)",[p,{mimetype:mime,size}]);await as(2);return p;};
 const submit=(path,revision=delivery.revision,key=uuid(),name='Setup brief.pdf')=>call('cb_submit_vendor_deliverable',[delivery.id,revision,key,path,name,'Version notes']);
 const review=(row,decision='Approved',note='',key=uuid())=>call('cb_review_vendor_deliverable',[row.id,row.revision,key,decision,note]);
 await t.test('VC-044 VC-045 VC-049 VC-050 owned supported files and bucket separation',async()=>{delivery=await save();for(const [i,mime] of ['application/pdf','image/jpeg','image/png','image/webp','text/plain','text/csv','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'].entries()){const path=await object('format'+i,mime);assert.equal((await submit(path)).version,i+1);}await assert.rejects(submit(ids[0]+'/foreign'),/own file/);await assert.rejects(submit(ids[2]+'/financial-only'),/supported vendor/);await as(0);});
 await t.test('VC-051 VC-052 VC-084 submission retries and stale instruction protection',async()=>{const path=await object('retry');const key=uuid(),row=await submit(path,delivery.revision,key);assert.equal((await submit(path,delivery.revision,key)).id,row.id);await assert.rejects(submit(path,delivery.revision,key,'Altered.pdf'),e=>e.code==='PT409');await assert.rejects(submit(path,99),e=>e.code==='PT409');await as(0);});
 await t.test('VC-046 VC-048 file metadata rejects zero and oversized files at submission',async()=>{for(const size of [0,20971521]){const path=await object('badsize'+size,'application/pdf',size);await assert.rejects(submit(path),/size|20 MB/i);}await as(0);});
 await t.test('VC-053 fifty versions persist and the fifty-first is rejected',async()=>{await as(0);const original=delivery;delivery=await save({...base,title:'Version boundary'});const path=await object('fifty');for(let i=1;i<=50;i++)assert.equal((await submit(path)).version,i);await assert.rejects(submit(path),/fifty/);await as(0);const rows=await call('cb_vendor_deliverables',[delivery.id]);assert.equal(rows.submissions.length,50);assert.equal(rows.latest,50);delivery=original;});
 await t.test('VC-056 VC-057 VC-058 VC-059 VC-060 VC-061 VC-063 VC-064 immutable latest reviews and no work/payment side effects',async()=>{
 const p1=await object('review1'),first=await submit(p1);await assert.rejects(review(first),/Planning review/);await as(0);
 for(const note of ['', '\t\n', '\u00a0'])await assert.rejects(review(first,'Changes requested',note),/explain/i);
 const changed=await review(first,'Changes requested','Adjust floral height');assert.equal(changed.reviewed_by,ids[0]);assert(changed.reviewed_at);await assert.rejects(review(changed),/already/);
 const p2=await object('review2'),second=await submit(p2);const p3=await object('review3'),third=await submit(p3);await as(0);await assert.rejects(review(second),e=>e.code==='PT409');
 const before=(await list()).items.find(r=>r.id===delivery.id);const approved=await review(third);assert.equal(approved.status,'Approved');const after=(await list()).items.find(r=>r.id===delivery.id);assert.equal(after.status,before.status);assert.equal(after.revision,before.revision);await db.exec('reset role');assert.equal((await one('select count(*)::int n from public.cb_shared_payments')).n,0);await as(0);
 });
 await t.test('VC-055 VC-065 cancelled work denies new submissions and reviews',async()=>{const path=await object('cancelled');const row=await submit(path);await as(0);delivery=await save({...base,status:'Cancelled',progressNote:'No longer needed'},delivery.id,delivery.revision);await assert.rejects(review(row),/Cancelled/);await as(2);await assert.rejects(submit(path),/not accepting/);await as(0);});
 await t.test('VC-068 VC-069 VC-070 reassignment separates work access from uploader ownership and protects referenced files',async()=>{
 const original=await save();delivery=original;const path=await object('ownership');await submit(path);await as(0);assert.equal(await call('cb_file_referenced',['cb-vendor-deliverables',path]),true);
 await save({...base,assignedTo:ids[1]},original.id,original.revision);await as(2);await assert.rejects(call('cb_vendor_deliverables',[original.id]),/access/i);assert.equal(await call('cb_vendor_submission_file_access',['cb-vendor-deliverables',path]),false);assert.equal((await one("select count(*)::int n from storage.objects where bucket_id='cb-vendor-deliverables' and name=$1",[path])).n,1);await as(0);
 });
 await t.test('VC-074 VC-075 VC-077 VC-078 timezone deadline boundaries, actor exclusion and private-note redaction',async()=>{
 await as(2);await q("select public.cb_set_planning_preferences(array['assignments','deadlines'],'Pacific/Kiritimati')");await db.exec('reset role');const today=(await one('select public.cb_decision_local_day($1)::text as local_day',[ids[2]])).local_day;
 await as(0);const target=await save({...base,title:'Confidential rehearsal',instructions:'SECRET INSTRUCTIONS',progressNote:'SECRET NOTE',due:today});
 const notices=async()=>((await call('cb_planning_inbox',[])).items||[]).filter(n=>n.source_kind==='vendor_work'&&n.source_id===target.id);
 const own=(await notices()).filter(n=>n.kind==='vendor_work_updated:'+target.revision);assert.equal(own.length,0);
 await as(2);const rows=await notices();assert(rows.some(n=>n.kind==='vendor_work_due_today'));assert(!JSON.stringify(rows).includes('SECRET'));const first=rows.length;assert.equal((await notices()).length,first);
 await as(0);const future=(await one("select ($1::date+3)::text as local_day",[today])).local_day;let row=await save({...base,due:future},target.id,target.revision);await as(2);assert((await notices()).some(n=>n.kind==='vendor_work_due_soon'));
 await as(0);const later=(await one("select ($1::date+4)::text as local_day",[today])).local_day;row=await save({...base,due:later},row.id,row.revision);await as(2);assert(!(await notices()).some(n=>n.category==='deadlines'));await as(0);
 const past=(await one("select ($1::date-1)::text as local_day",[today])).local_day;await save({...base,due:past},row.id,row.revision);await as(2);assert((await notices()).some(n=>n.kind==='vendor_work_overdue'));await as(0);
 });
 await t.test('VC-073 deliverable bucket stays private and anonymous identities cannot enumerate objects',async()=>{await db.exec('reset role');assert.equal((await one("select public from storage.buckets where id='cb-vendor-deliverables'")).public,false);await db.exec('set role anon');await assert.rejects(q("select * from storage.objects where bucket_id='cb-vendor-deliverables'"),/permission denied/);await as(0);});
 await t.test('VC-080 VC-086 archived vendor blocks stale-form mutations and hides obsolete notifications/digest items',async()=>{await as(0);await call('cb_save_shared_vendor',[project.id,vendor.id,uuid(),'vc-reliability',vendor.revision,'QA production team',{},[ids[2]],true]);await assert.rejects(save(),/access/i);await assert.rejects(call('cb_update_vendor_progress',[work.id,work.revision,uuid(),'Ready','Ready']),/access/i);await as(2);const inbox=await call('cb_planning_inbox',[]);assert.equal(inbox.items.filter(n=>n.source_kind==='vendor_work').length,0);await db.exec('reset role');const digest=await one("select * from public.cb_planning_digest_items($1,now()-interval '1 day',now())",[ids[2]]);assert.equal(digest.quantity,0);await as(0);});
 }finally{await db.close();}
});
