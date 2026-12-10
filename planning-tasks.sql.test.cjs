const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
test('Feature 04 task boundary and permission scenarios',{skip:!process.env.CB_PGLITE_PATH},async t=>{
 const {PGlite}=require(process.env.CB_PGLITE_PATH),db=new PGlite(),ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444'];let project,event;
 const q=(sql,args)=>db.query(sql,args),one=async(sql,args)=>(await q(sql,args)).rows[0];
 const as=async i=>{await db.exec('reset role');await q("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:ids[i],email:['bride','planner','vendor','other'][i]+'@example.com'})]);await db.exec('set role authenticated');};
 try{await db.exec(`create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
 create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
 create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;grant usage on schema auth,public to authenticated;`);
 for(let i=0;i<4;i++)await q('insert into auth.users values($1,$2,now())',[ids[i],['bride','planner','vendor','other'][i]+'@example.com']);
 await db.exec(fs.readFileSync('supabase/collaboration.sql','utf8'));await db.exec(fs.readFileSync('supabase/accounts.sql','utf8'));
 await q("insert into public.cb_profiles(user_id,full_name,account_type,business_name) values($1,'Planner','planner','Planner Studio')",[ids[1]]);
 const sql=fs.readFileSync('supabase/wedding-projects.sql','utf8');await db.exec(sql);await db.exec(sql);const planningSQL=fs.readFileSync('supabase/shared-planning.sql','utf8');await db.exec(planningSQL);await db.exec(planningSQL);const rolesSQL=fs.readFileSync('supabase/team-invitation-roles.sql','utf8');await db.exec(rolesSQL);await db.exec(rolesSQL);
 await db.exec(`create schema storage;create table storage.objects(bucket_id text,name text,metadata jsonb);alter table storage.objects enable row level security;grant usage on schema storage to authenticated;grant select on storage.objects to authenticated;create table public.cb_file_reservations(bucket text,path text,deleting boolean default false);create function public.cb_file_referenced(text,text) returns boolean language sql as $$select false$$;`);
 const boardSQL=fs.readFileSync('supabase/task-board.sql','utf8');await db.exec(boardSQL);await db.exec(boardSQL);const celebrationSQL=fs.readFileSync('supabase/celebration-workspace.sql','utf8');await db.exec(celebrationSQL);await db.exec(celebrationSQL);const timelineSQL=fs.readFileSync('supabase/shared-timeline.sql','utf8');await db.exec(timelineSQL);await db.exec(timelineSQL);const notificationSQL=fs.readFileSync('supabase/planning-notifications.sql','utf8');await db.exec(notificationSQL);await db.exec(notificationSQL);await db.exec(fs.readFileSync('supabase/collaboration-access.sql','utf8'));
 await db.exec(fs.readFileSync('supabase/project-validation.sql','utf8'));await db.exec(fs.readFileSync('supabase/project-validation.sql','utf8'));
 await as(0);

 project=await one("select * from public.cb_create_wedding_project('qa:tasks','QA task suite','{}',0,'USD')");
 const fresh=async(ref,plan={},approval=false,approver='',assignee='bride@example.com')=>one("select * from public.cb_save_board_task($1,$2,0,$2,$3,null,'task','',$4,$5,$6)",[project.id,ref,assignee,plan,approval,approver]);
 const plan=async(task,value,approval=false,approver='')=>one('select * from public.cb_save_task_plan($1,$2,$3,$4,$5)',[task.id,task.revision,value,approval,approver]);
 await t.test('PT-020 pending invite is not an accepted assignee; email matching is case insensitive',async()=>{
 await q("insert into public.cb_invites(project_id,email,role,created_by) values($1,'vendor@example.com','friend',$2)",[project.id,ids[0]]);
 await assert.rejects(fresh('pending',{},false,'','vendor@example.com'),/accepted wedding team/);
 const x=await fresh('mixed',{},false,'',' BRIDE@EXAMPLE.COM ');assert.equal(x.assignee_email,'bride@example.com');
 });
 await t.test('PT-049 fifty subtasks accepted; fifty-one rejected atomically',async()=>{
 const subs=Array.from({length:50},(_,i)=>({id:'s'+i,title:'Step '+i,done:false}));let x=await fresh('limit',{subtasks:subs});assert.equal(x.plan.subtasks.length,50);
 await assert.rejects(plan(x,{subtasks:[...subs,{id:'extra',title:'Extra',done:false}]}),/50 subtasks/);assert.equal((await one('select * from public.cb_tasks where id=$1',[x.id])).revision,x.revision);
 });
 await t.test('PT-053-057 reject self, direct and indirect cycles, foreign and missing IDs',async()=>{
 let a=await fresh('chain-a'),b=await fresh('chain-b',{dependencies:[a.id]}),c=await fresh('chain-c',{dependencies:[b.id]});
 for(const dep of [a.id,b.id,c.id,'99999999-9999-4999-8999-999999999999'])await assert.rejects(plan(a,{dependencies:[dep]}),/prerequisite|cycle/);
 const foreign=await one("select * from public.cb_create_wedding_project('qa:other','Other','{}',0,'USD')");const ft=await one("select * from public.cb_save_shared_task($1,'f',0,'Other task','bride@example.com',null,'task','')",[foreign.id]);await assert.rejects(plan(a,{dependencies:[ft.id]}),/prerequisite/);
 });
 await t.test('PT-058 thirty prerequisites accepted; thirty-one rejected',async()=>{
 const ids=[];for(let i=0;i<31;i++)ids.push((await fresh('pre-'+i)).id);let x=await fresh('dep-limit',{dependencies:ids.slice(0,30)});assert.equal(x.plan.dependencies.length,30);await assert.rejects(plan(x,{dependencies:ids}),/30 prerequisites/);
 });
 await t.test('PT-050 stale subtask update conflicts without losing the first change',async()=>{
 let x=await fresh('concurrent',{subtasks:[{id:'a',title:'A',done:false},{id:'b',title:'B',done:false}]});const rev=x.revision;x=await one("select * from public.cb_task_step($1,$2,'a',true,false)",[x.id,rev]);await assert.rejects(q("select * from public.cb_task_step($1,$2,'b',true,false)",[x.id,rev]),/CB_TASK_CONFLICT/);x=await one("select * from public.cb_task_step($1,$2,'b',true,false)",[x.id,x.revision]);assert(x.plan.subtasks.every(s=>s.done));
 });
 await t.test('PT-062 invalid approval rejected and forged approved fields ignored',async()=>{
 await assert.rejects(fresh('bad-approver',{},true,'other@example.com'),/accepted team member/);
 const x=await fresh('forged',{approved_by:ids[3],approval:'Approved'},true,'bride@example.com');assert.equal(x.approved_by,null);assert.equal(x.plan.approved_by,undefined);
 });
 await t.test('PT-066 approval reset on edited plan; PT-040 completed plan is read only',async()=>{
 let x=await fresh('approved',{},true,'bride@example.com');x=await one("select * from public.cb_task_step($1,$2,'',true,true)",[x.id,x.revision]);assert.equal(x.approved_by,ids[0]);x=await plan(x,{priority:'High'},true,'bride@example.com');assert.equal(x.approved_by,null);await assert.rejects(q('select * from public.cb_set_shared_task_done($1,$2,true)',[x.id,x.revision]),/approver/);
 x=await one("select * from public.cb_task_step($1,$2,'',true,true)",[x.id,x.revision]);x=await one('select * from public.cb_set_shared_task_done($1,$2,true)',[x.id,x.revision]);await assert.rejects(plan(x,{}),/Reopen/);
 });
 await t.test('PT-080 blank and overlong comments rejected, boundary accepted',async()=>{
 const x=await fresh('comments');for(const body of ['', '   ','x'.repeat(3001)])await assert.rejects(q('select * from public.cb_add_task_comment($1,$2)',[x.id,body]));const comment=await one('select * from public.cb_add_task_comment($1,$2)',[x.id,'x'.repeat(3000)]);assert.equal(comment.author_id,ids[0]);
 });
 await t.test('PT-081 separate comment submissions retain both authenticated authorship records',async()=>{
 const x=await fresh('two-comments');await Promise.all(['One','Two'].map(body=>q('select * from public.cb_add_task_comment($1,$2)',[x.id,body])));assert.equal((await q('select * from public.cb_task_comments where task_id=$1',[x.id])).rows.length,2);
 });

 await t.test('PT-018,028-033 assignment and reassignment enforce current project membership',async()=>{
 await as(0);for(const n of [2,3]){const inv=await one("insert into public.cb_invites(project_id,email,role,created_by) values($1,$2,'friend',$3) returning token",[project.id,['bride','planner','vendor','other'][n]+'@example.com',ids[0]]);await as(n);await q('select public.cb_accept_invite($1)',[inv.token]);await as(0);}
 let x=await fresh('reassign',{},false,'','vendor@example.com');await as(2);assert.equal((await q('select * from public.cb_tasks where id=$1',[x.id])).rows.length,1);await assert.rejects(q("select * from public.cb_save_shared_task($1,'reassign',$2,'Changed','other@example.com',null,'task','')",[project.id,x.revision]),/access denied/);await as(3);assert.equal((await q('select * from public.cb_tasks where id=$1',[x.id])).rows.length,0);
 await as(0);x=await one("select * from public.cb_save_shared_task($1,'reassign',$2,'Reassigned','other@example.com',null,'task','')",[project.id,x.revision]);await as(2);assert.equal((await q('select * from public.cb_tasks where id=$1',[x.id])).rows.length,0);await assert.rejects(q('select * from public.cb_set_shared_task_done($1,$2,true)',[x.id,x.revision]),/access denied/);
 await as(3);assert.equal((await q('select * from public.cb_tasks where id=$1',[x.id])).rows.length,1);await as(0);await q('select public.cb_remove_member($1,$2)',[project.id,ids[3]]);await as(3);assert.equal((await q('select * from public.cb_tasks where id=$1',[x.id])).rows.length,0);await assert.rejects(q("select * from public.cb_add_task_comment($1,'No')",[x.id]),/access denied/);await as(0);
 });
 await t.test('PT-063,064,068 only designated current approver authorizes completion',async()=>{
 let x=await fresh('current-approval',{},true,'vendor@example.com');await assert.rejects(q("select * from public.cb_task_step($1,$2,'',true,true)",[x.id,x.revision]),/designated/);await as(2);x=await one("select * from public.cb_task_step($1,$2,'',true,true)",[x.id,x.revision]);assert.equal(x.approved_by,ids[2]);await as(0);await q('select public.cb_remove_member($1,$2)',[project.id,ids[2]]);await assert.rejects(q('select * from public.cb_set_shared_task_done($1,$2,true)',[x.id,x.revision]),/approver/);
 });
 await t.test('PT-079,081 authenticated concurrent comments keep both authors',async()=>{
 const inv=await one("insert into public.cb_invites(project_id,email,role,created_by) values($1,'vendor@example.com','friend',$2) returning token",[project.id,ids[0]]);await as(2);await q('select public.cb_accept_invite($1)',[inv.token]);await as(0);const x=await fresh('multi-author',{},false,'','vendor@example.com');await q("select * from public.cb_add_task_comment($1,'Owner comment')",[x.id]);await as(2);await q("select * from public.cb_add_task_comment($1,'Member comment')",[x.id]);const comments=(await q('select * from public.cb_task_comments where task_id=$1',[x.id])).rows;assert.equal(comments.length,2);assert.deepEqual(new Set(comments.map(x=>x.author_id)),new Set([ids[0],ids[2]]));await as(0);
 });
 await t.test('PT-085,087,088 shared file ownership, revocation and reference protection',async()=>{
 const x=await fresh('files',{},false,'','vendor@example.com'),path=ids[0]+'/qa-file.pdf';await db.exec('reset role');await q("insert into storage.objects values('cb-documents',$1,'{}')",[path]);await as(0);const a=await one("select * from public.cb_link_task_file($1,'cb-documents',$2,'QA.pdf')",[x.id,path]);const again=await one("select * from public.cb_link_task_file($1,'cb-documents',$2,'QA.pdf')",[x.id,path]);assert.equal(a.id,again.id);assert.equal((await one("select public.cb_file_referenced('cb-documents',$1) value",[path])).value,true);
 await as(2);assert.equal((await one("select public.cb_task_file_access('cb-documents',$1) value",[path])).value,true);await assert.rejects(q("select * from public.cb_link_task_file($1,'cb-documents',$2,'Private.pdf')",[x.id,path]),/own document/);await as(0);await q('select public.cb_remove_member($1,$2)',[project.id,ids[2]]);await as(2);assert.equal((await one("select public.cb_task_file_access('cb-documents',$1) value",[path])).value,false);await as(0);await q('select public.cb_unlink_task_file($1)',[a.id]);assert.equal((await one("select public.cb_file_referenced('cb-documents',$1) value",[path])).value,false);await db.exec('reset role');assert.equal((await q('select * from storage.objects where name=$1',[path])).rows.length,1);await as(0);
 });

 await t.test('PT-052,059,060 all prerequisites are enforced and removal changes only the link',async()=>{
 let a=await fresh('multi-a'),b=await fresh('multi-b'),c=await fresh('multi-c',{dependencies:[a.id,b.id]});await q('select * from public.cb_set_shared_task_done($1,$2,true)',[a.id,a.revision]);await assert.rejects(q('select * from public.cb_set_shared_task_done($1,$2,true)',[c.id,c.revision]),/prerequisite/);c=await plan(c,{dependencies:[a.id]});c=await one('select * from public.cb_set_shared_task_done($1,$2,true)',[c.id,c.revision]);assert(c.done);assert.equal((await one('select * from public.cb_tasks where id=$1',[b.id])).done,false);assert.equal((await q('select * from public.cb_tasks where id=any($1::uuid[])',[[a.id,b.id,c.id]])).rows.length,3);
 let x=await fresh('chain-x'),y=await fresh('chain-y',{dependencies:[x.id]}),z=await fresh('chain-z',{dependencies:[y.id]});await q('select * from public.cb_set_shared_task_done($1,$2,true)',[x.id,x.revision]);await assert.rejects(q('select * from public.cb_set_shared_task_done($1,$2,true)',[z.id,z.revision]),/prerequisite/);y=await one('select * from public.cb_set_shared_task_done($1,$2,true)',[y.id,y.revision]);z=await one('select * from public.cb_set_shared_task_done($1,$2,true)',[z.id,z.revision]);assert(y.done&&z.done);
 });
 await t.test('PT-035,043 status changes and milestone completion cycles remain consistent',async()=>{
 let x=await one("select * from public.cb_save_board_task($1,'milestone-cycle',0,'QA milestone','bride@example.com',null,'milestone','','{}',false,'')",[project.id]);for(const status of ['In progress','Waiting','To do']){x=await plan(x,{status});assert.equal(x.plan.status,status);}for(const done of [true,false,true]){x=await one('select * from public.cb_set_shared_task_done($1,$2,$3)',[x.id,x.revision,done]);assert.equal(x.done,done);assert.equal(x.kind,'milestone');}
 });
 await t.test('PT-067 changing or removing an approver resets approval and pending responsibility',async()=>{
 let x=await fresh('change-approver',{},true,'bride@example.com');x=await one("select * from public.cb_task_step($1,$2,'',true,true)",[x.id,x.revision]);x=await plan(x,{},false,'');assert.equal(x.approved_by,null);assert.equal(x.approval_required,false);assert.equal(x.approver_email,'');await assert.rejects(q("select * from public.cb_task_step($1,$2,'',true,true)",[x.id,x.revision]),/designated/);
 });
 await t.test('PT-033 membership in another wedding is not valid for assignment here',async()=>{
 const other=await one("select * from public.cb_create_wedding_project('qa:foreign-member','Foreign member wedding','{}',0,'USD')");const inv=await one("insert into public.cb_invites(project_id,email,role,created_by) values($1,'other@example.com','friend',$2) returning token",[other.id,ids[0]]);await as(3);await q('select public.cb_accept_invite($1)',[inv.token]);await as(0);await assert.rejects(fresh('wrong-project-member',{},false,'','other@example.com'),/accepted wedding team/);
 });
 await t.test('PT-084 shared file count limit accepts ten and rejects eleven',async()=>{
 const x=await fresh('attachment-limit');for(let i=0;i<11;i++){const path=ids[0]+'/limit-'+i+'.pdf';await db.exec('reset role');await q("insert into storage.objects values('cb-documents',$1,'{}')",[path]);await as(0);const operation=q("select * from public.cb_link_task_file($1,'cb-documents',$2,'QA.pdf')",[x.id,path]);if(i<10)await operation;else await assert.rejects(operation,/ten attachments/);}assert.equal((await q('select * from public.cb_task_attachments where task_id=$1',[x.id])).rows.length,10);
 });

 await t.test('PT-027 bride partner and planner may manage only accepted wedding tasks',async()=>{
 const inv=await one("insert into public.cb_invites(project_id,email,role,created_by) values($1,'planner@example.com','planner',$2) returning token",[project.id,ids[0]]);await as(1);await q('select public.cb_accept_invite($1)',[inv.token]);await as(0);for(const role of ['bride','partner','planner']){await q('select public.cb_set_project_member($1,$2,$3,false)',[project.id,ids[1],role]);await as(1);const x=await fresh('role-'+role,{},false,'','planner@example.com');assert.equal(x.assignee_email,'planner@example.com');await as(0);}
 });

 await t.test('PT-031 cached task and file identifiers do not preserve access after reassignment',async()=>{
 const inv=await one("insert into public.cb_invites(project_id,email,role,created_by) values($1,'vendor@example.com','friend',$2) returning token",[project.id,ids[0]]);await as(2);await q('select public.cb_accept_invite($1)',[inv.token]);await as(0);let x=await fresh('cached-reassignment',{},false,'','vendor@example.com');const path=ids[0]+'/cached-reassignment.pdf';await db.exec('reset role');await q("insert into storage.objects values('cb-documents',$1,'{}')",[path]);await as(0);const file=await one("select * from public.cb_link_task_file($1,'cb-documents',$2,'QA.pdf')",[x.id,path]);await as(2);assert.equal((await q('select * from public.cb_tasks where id=$1',[x.id])).rows.length,1);assert.equal((await one("select public.cb_task_file_access('cb-documents',$1) value",[path])).value,true);await as(0);x=await one("select * from public.cb_save_shared_task($1,'cached-reassignment',$2,'Reassigned','bride@example.com',null,'task','')",[project.id,x.revision]);await as(2);assert.equal((await q('select * from public.cb_tasks where id=$1',[x.id])).rows.length,0);assert.equal((await q('select * from public.cb_task_attachments where id=$1',[file.id])).rows.length,0);assert.equal((await one("select public.cb_task_file_access('cb-documents',$1) value",[path])).value,false);await assert.rejects(q('select * from public.cb_set_shared_task_done($1,$2,true)',[x.id,x.revision]),/access denied/);await as(0);
 });
 await t.test('PT-088 unlinking one shared reference preserves another and protects cleanup',async()=>{
 const x=await fresh('file-ref-a'),y=await fresh('file-ref-b'),path=ids[0]+'/two-references.pdf';await db.exec('reset role');await q("insert into storage.objects values('cb-documents',$1,'{}')",[path]);await as(0);const first=await one("select * from public.cb_link_task_file($1,'cb-documents',$2,'First.pdf')",[x.id,path]);const second=await one("select * from public.cb_link_task_file($1,'cb-documents',$2,'Second.pdf')",[y.id,path]);await q('select public.cb_unlink_task_file($1)',[first.id]);assert.equal((await one("select public.cb_file_referenced('cb-documents',$1) value",[path])).value,true);assert.equal((await q('select * from public.cb_task_attachments where id=$1',[second.id])).rows.length,1);await q('select public.cb_unlink_task_file($1)',[second.id]);assert.equal((await one("select public.cb_file_referenced('cb-documents',$1) value",[path])).value,false);
 });
 await t.test('PT-102 forged foreign task comment and file identifiers cannot bypass RLS',async()=>{
 const x=await fresh('forged-identifiers');const comment=await one("select * from public.cb_add_task_comment($1,'Private comment')",[x.id]);await as(3);assert.equal((await q('select * from public.cb_tasks where id=$1',[x.id])).rows.length,0);assert.equal((await q('select * from public.cb_task_comments where id=$1',[comment.id])).rows.length,0);await assert.rejects(q("select * from public.cb_add_task_comment($1,'Forged')",[x.id]),/access denied/);await assert.rejects(q("select * from public.cb_save_task_plan($1,$2,'{}',false,'')",[x.id,x.revision]),/access denied/);await as(0);
 });
 await t.test('PT-104 archived projects reject comment and subtask writes',async()=>{
 let x=await fresh('archived',{subtasks:[{id:'a',title:'A',done:false}]});const p=await one('select * from public.cb_projects where id=$1',[project.id]);await q('select * from public.cb_set_project_archived($1,$2,true)',[p.id,p.revision]);await assert.rejects(q("select * from public.cb_add_task_comment($1,'No')",[x.id]),/access denied/);await assert.rejects(q("select * from public.cb_task_step($1,$2,'a',true,false)",[x.id,x.revision]),/access denied/);await assert.rejects(q("select * from public.cb_link_task_file($1,'cb-documents',$2,'QA.pdf')",[x.id,ids[0]+'/limit-0.pdf']),/access denied/);
 });
 }finally{await db.close();}
});
