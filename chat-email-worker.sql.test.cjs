const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
test('CH-099 queued email dispatch permission checks',{skip:!process.env.CB_PGLITE_PATH},async t=>{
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
 const boardSQL=fs.readFileSync('supabase/task-board.sql','utf8');await db.exec(boardSQL);await db.exec(boardSQL);const celebrationSQL=fs.readFileSync('supabase/celebration-workspace.sql','utf8');await db.exec(celebrationSQL);await db.exec(celebrationSQL);const timelineSQL=fs.readFileSync('supabase/shared-timeline.sql','utf8');await db.exec(timelineSQL);await db.exec(timelineSQL);
 await as(0);


 await db.exec('reset role');const chatSQL=fs.readFileSync('supabase/communication-hub.sql','utf8');await db.exec(chatSQL);await db.exec(chatSQL);
 await db.exec(fs.readFileSync('supabase/collaboration-access.sql','utf8'));
 await as(0);project=await one("select * from public.cb_create_wedding_project('chat:wedding','Our wedding','{}',0,'USD')");
 for(const [i,role] of [[1,'planner'],[2,'friend']]){const invite=await one("insert into public.cb_invites(project_id,email,role,created_by) values($1,$2,$3,$4) returning token",[project.id,['bride','planner','vendor'][i]+'@example.com',role,ids[0]]);await as(i);await q('select public.cb_accept_invite($1)',[invite.token]);await as(0);}

 await db.exec('reset role');const toolsSQL=fs.readFileSync('supabase/chat-tools.sql','utf8');await db.exec(toolsSQL);await db.exec(toolsSQL);await as(0);

 await db.exec('reset role');
 await db.exec(`create schema vault;create table vault.decrypted_secrets(name text,decrypted_secret text);insert into vault.decrypted_secrets values('cobridey_resend_api_key','synthetic-not-a-real-key');create schema net;create table net._http_response(id bigint,status_code integer,error_msg text,timed_out boolean,content text);create table public.qa_email_calls(id bigint generated always as identity,body jsonb);create function net.http_post(url text,body jsonb,headers jsonb,timeout_milliseconds integer) returns bigint language plpgsql as $$declare n bigint;begin insert into public.qa_email_calls(body) values(body) returning id into n;return n;end$$;`);
 for(const f of ['planning-notifications','planning-email','shared-decisions','decision-notifications','chat-notifications'])await db.exec(fs.readFileSync('supabase/'+f+'.sql','utf8'));
 const run=async()=>(await one('select public.cb_process_planning_email() data')).data;
 const zone=(await one("select name from pg_timezone_names where (now() at time zone name)::time>=time '09:00' order by name limit 1")).name;
 let thread;
 const prepare=async()=>{await db.exec('reset role');await db.exec('truncate public.cb_planning_email_jobs,public.qa_email_calls');await as(0);thread=(await one("select public.cb_create_chat($1,'Worker QA',array[$2]::uuid[]) id",[project.id,ids[2]])).id;await as(2);await q("select public.cb_set_planning_delivery(array['messages'],$1,true)",[zone]);await q('select public.cb_set_chat_delivery($1,false,true)',[thread]);await as(0);await q("select public.cb_send_chat_message($1,gen_random_uuid(),'PRIVATE QA BODY','[]')",[thread]);await db.exec('reset role');await q("update public.cb_planning_preferences set email_opted_at=now()-interval '1 day' where user_id=$1",[ids[2]]);await q("insert into public.cb_planning_email_jobs(user_id,local_day,notice_through) values($1,(now() at time zone $2)::date,now())",[ids[2],zone]);};
 const cancelled=async()=>{assert.equal((await run()).status,'idle');assert.equal((await one('select state from public.cb_planning_email_jobs')).state,'cancelled');assert.equal(Number((await one('select count(*) n from public.qa_email_calls')).n),0);};
 await t.test('read after queue cancels dispatch',async()=>{await prepare();await as(2);const h=(await one('select public.cb_chat_history($1,null) data',[thread])).data;await q('select public.cb_mark_chat_read($1,$2)',[thread,h.messages.at(-1).id]);await db.exec('reset role');await cancelled();});
 await t.test('mute after queue cancels dispatch',async()=>{await prepare();await as(2);await q('select public.cb_set_chat_delivery($1,true,true)',[thread]);await db.exec('reset role');await cancelled();});
 await t.test('removal after queue cancels dispatch',async()=>{await prepare();await as(0);await q('select public.cb_chat_remove_person($1,$2)',[thread,ids[2]]);await db.exec('reset role');await cancelled();});
 await t.test('opt-out after queue cancels dispatch',async()=>{await prepare();await q('update public.cb_planning_preferences set email_opt_in=false where user_id=$1',[ids[2]]);await cancelled();});
 await t.test('unverified recipient cancels dispatch',async()=>{await prepare();await q('update auth.users set email_confirmed_at=null where id=$1',[ids[2]]);await cancelled();await q('update auth.users set email_confirmed_at=now() where id=$1',[ids[2]]);});
 await t.test('eligible dispatch excludes private content and is paced',async()=>{await prepare();assert.equal((await run()).status,'submitted');const payload=(await one('select body from public.qa_email_calls')).body;assert.deepEqual(payload.to,['vendor@example.com']);assert(!JSON.stringify(payload).includes('PRIVATE QA BODY'));assert.equal((await run()).status,'paced');assert.equal(Number((await one('select count(*) n from public.qa_email_calls')).n),1);});
 }finally{await db.close();}
});
