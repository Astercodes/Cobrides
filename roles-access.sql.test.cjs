const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{randomUUID}=require('node:crypto');
test('Feature 10 authoritative roles and access boundaries',{skip:!process.env.CB_PGLITE_PATH},async t=>{
 const {PGlite}=require(process.env.CB_PGLITE_PATH),db=new PGlite(),baseRoles=['bride','planner','partner','family','sibling','friend','bridal-party','vendor','guest'],users=Object.fromEntries(['owner','other',...baseRoles].map(r=>[r,randomUUID()]));
 const q=(s,a)=>db.query(s,a),one=async(s,a)=>(await q(s,a)).rows[0];
 const as=async name=>{await db.exec('reset role');await q("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:users[name],email:name+'@example.com'})]);await db.exec('set role authenticated');};
 const ctx=async pid=>(await one('select public.cb_collab_context($1) value',[pid])).value;
 const create=async(title,grants=[],project=p.id)=>one('select * from public.cb_save_collab_role($1,null,0,$2,$3)',[project,title,grants]);
 const assign=async(user,role,expires=null,revision=0,project=p.id)=>one('select * from public.cb_assign_collab_role($1,$2,$3,$4,$5)',[project,users[user]||user,role,expires,revision]);
 let p,other,allRole;
 try{
  await db.exec(`create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;grant usage on schema auth,public to authenticated;`);
  for(const [name,id]of Object.entries(users))await q('insert into auth.users values($1,$2,now())',[id,name+'@example.com']);
  for(const file of ['collaboration','accounts','wedding-projects','shared-planning','team-invitation-roles','collaboration-access'])await db.exec(fs.readFileSync('supabase/'+file+'.sql','utf8'));
  if(fs.existsSync('supabase/roles-access-reliability.sql')){await db.exec(fs.readFileSync('supabase/roles-access-reliability.sql','utf8'));await db.exec(fs.readFileSync('supabase/roles-access-reliability.sql','utf8'));}
  await as('owner');p=await one("select * from public.cb_create_wedding_project('qa:roles-one','QA access one','{}',12345,'USD')");
  await as('other');other=await one("select * from public.cb_create_wedding_project('qa:roles-two','QA access two','{}',98765,'USD')");
  await db.exec('reset role');for(const role of baseRoles)await q('insert into public.cb_members(project_id,user_id,role) values($1,$2,$3)',[p.id,users[role],role]);await as('owner');
  await t.test('RA-002 RA-008 owner and every base role have the expected permission matrix',async()=>{
   const owner=await ctx(p.id);assert.deepEqual(owner,{owner:true,write:true,invite:true,finance:true,events:true});
   for(const role of baseRoles){await as(role);assert.deepEqual(await ctx(p.id),{owner:false,write:['bride','planner','partner'].includes(role),invite:['bride','planner'].includes(role),finance:role==='bride',events:true});assert.equal((await one("select public.cb_project_access($1,'unknown') value",[p.id])).value,false);}await as('owner');
  });
  await t.test('RA-001 RA-004 RA-017 RA-079 unrelated accounts and non-owners cannot manage or inspect other assignments',async()=>{
   for(const role of ['other',...baseRoles]){await as(role);await assert.rejects(create('Unauthorized '+role),/Only the owner/);if(role==='other')await assert.rejects(ctx(p.id),/denied/);assert.equal((await q('select * from public.cb_collab_access where project_id=$1 and user_id<>$2',[p.id,users[role]])).rows.length,0);}await db.exec('reset role');await db.exec('set role anon');await assert.rejects(q('select public.cb_collab_context($1)',[p.id]),/permission denied/);await as('owner');
  });
  await t.test('RA-013 RA-014 RA-041 RA-056 all custom grants cannot elevate any base role',async()=>{
   allRole=await create('All supported restrictions',['events.read','planning.write','finance.read','team.invite']);
   for(const role of baseRoles){await assign(role,allRole.id);await as(role);const actual=await ctx(p.id);assert.equal(actual.write,['bride','planner','partner'].includes(role));assert.equal(actual.invite,['bride','planner'].includes(role));assert.equal(actual.finance,role==='bride');await as('owner');}
  });
  await t.test('RA-018 RA-019 RA-020 names validate their boundaries and preserve international text',async()=>{
   for(const title of ['', '   ','x'.repeat(101)])await assert.rejects(create(title),/name|check constraint/i);
   assert.equal((await create('x'.repeat(100))).title.length,100);assert.equal((await create('Ìdílé · 家族 & équipe')).title,'Ìdílé · 家族 & équipe');
  });
  await t.test('RA-022 RA-024 invalid, missing and null-containing scope arrays are rejected',async()=>{
   for(const grants of [null,['invented'],['events.read',null],['planning.write']])await assert.rejects(create('Invalid permission',grants),/supported permissions|event schedule/);
  });
  await t.test('RA-021 RA-036 identical create retries reuse one role instead of creating ambiguous names',async()=>{
   const first=await create('Retry-safe role',['events.read']),count=(await one('select count(*)::int count from public.cb_project_activity where project_id=$1',[p.id])).count;
   const repeated=await create('Retry-safe role',['events.read']);assert.equal(repeated.id,first.id);assert.equal((await one('select count(*)::int count from public.cb_project_activity where project_id=$1',[p.id])).count,count);
   await assert.rejects(create('retry-safe role',['finance.read']),/already exists/i);
  });
  await t.test('RA-023 RA-039 empty scopes retain membership but deny all managed capabilities',async()=>{
   const empty=await create('Basic membership only');const old=await one('select * from public.cb_collab_access where project_id=$1 and user_id=$2',[p.id,users.planner]);await assign('planner',empty.id,null,old.revision);await as('planner');assert.deepEqual(await ctx(p.id),{owner:false,write:false,invite:false,finance:false,events:false});assert.equal((await one('select public.cb_member($1) value',[p.id])).value,true);await assert.rejects(q("select * from public.cb_save_shared_task($1,'qa:blocked',0,'Blocked task','','2027-01-01','task','')",[p.id]),/denied/);await as('owner');
  });
  await t.test('RA-026 RA-027 role revisions reject conflicting edits and preserve other assigned roles',async()=>{
   const role=await create('Shared restriction',['events.read']),before=await one('select * from public.cb_collab_access where project_id=$1 and user_id=$2',[p.id,users.partner]);await assign('partner',role.id,null,before.revision);
   const updated=await one('select * from public.cb_save_collab_role($1,$2,$3,$4,$5)',[p.id,role.id,role.revision,'Shared restriction updated',['events.read','planning.write']]);assert.equal(updated.revision,2);await assert.rejects(q('select * from public.cb_save_collab_role($1,$2,1,$3,$4)',[p.id,role.id,'Stale update',[]]),e=>e.code==='PT409');await as('partner');assert.equal((await ctx(p.id)).write,true);await as('owner');
  });
  await t.test('RA-029 RA-030 RA-031 RA-035 assignments reject missing members, foreign roles and stale revisions',async()=>{
   await assert.rejects(assign('other',allRole.id),/accepted teammate/);await as('other');const foreign=await create('Foreign role',[],other.id);await as('owner');await assert.rejects(assign('friend',foreign.id,null,1),/role from this wedding/);await assert.rejects(assign('friend',allRole.id,null,null),e=>e.code==='PT409');await assert.rejects(assign('friend',null,'2000-01-01',0),e=>e.code==='PT409');
  });
  await t.test('RA-036 retrying a committed assignment does not change revision or audit twice',async()=>{
   const before=await one('select * from public.cb_collab_access where project_id=$1 and user_id=$2',[p.id,users.friend]);const first=await assign('friend',null,null,before.revision),count=(await one('select count(*)::int count from public.cb_project_activity where project_id=$1',[p.id])).count;const retry=await assign('friend',null,null,before.revision);assert.equal(retry.revision,first.revision);assert.equal((await one('select count(*)::int count from public.cb_project_activity where project_id=$1',[p.id])).count,count);
  });
  await t.test('RA-037 owner restrictions never remove ownership authority',async()=>{
   await assert.rejects(assign('owner',allRole.id,'2000-01-01'),/owner|accepted teammate/i);assert.equal((await ctx(p.id)).owner,true);
  });
  await t.test('RA-047 RA-048 RA-049 RA-054 financial access requires both layers and owner-only changes',async()=>{
   const read=await create('Financial observer',['finance.read']);let row=await one('select * from public.cb_collab_access where project_id=$1 and user_id=$2',[p.id,users.planner]);await assign('planner',read.id,null,row.revision);await as('planner');assert.equal((await ctx(p.id)).finance,false);await assert.rejects(q("select public.cb_set_project_member($1,$2,'planner',true)",[p.id,users.planner]),/owner/);await as('owner');await q("select public.cb_set_project_member($1,$2,'planner',true)",[p.id,users.planner]);await as('planner');assert.equal((await ctx(p.id)).finance,true);assert.equal((await ctx(p.id)).write,false);await assert.rejects(q("select * from public.cb_update_wedding_project($1,1,'Forbidden','{}',0,'USD')",[p.id]),/denied/);await as('owner');row=await one('select * from public.cb_collab_access where project_id=$1 and user_id=$2',[p.id,users.planner]);await assign('planner',allRole.id,null,row.revision);await as('planner');assert.equal((await ctx(p.id)).finance,true);await as('owner');
  });
  await t.test('RA-061 RA-062 RA-063 RA-064 RA-065 server expiry uses the exact timestamp boundary',async()=>{
   for(const [date,expected]of [[new Date(Date.now()+3600000).toISOString(),true],['2000-01-01T00:00:00Z',false],[null,true]]){const row=await one('select * from public.cb_collab_access where project_id=$1 and user_id=$2',[p.id,users.friend]);await assign('friend',null,date,row.revision);await as('friend');assert.equal((await one('select public.cb_member($1) value',[p.id])).value,expected);await as('owner');}
   await db.exec('begin');try{const row=await one('select * from public.cb_collab_access where project_id=$1 and user_id=$2',[p.id,users.friend]);await q('select * from public.cb_assign_collab_role($1,$2,null,now(),$3)',[p.id,users.friend,row.revision]);await as('friend');assert.equal((await one('select public.cb_member($1) value',[p.id])).value,false);}finally{await db.exec('rollback');await as('owner');}
  });
  await t.test('RA-066 RA-067 expiry timestamps preserve timezone offsets across DST',async()=>{
   const first='2027-11-07T01:30:00-04:00',second='2027-11-07T01:30:00-05:00';let row=await one('select * from public.cb_collab_access where project_id=$1 and user_id=$2',[p.id,users.friend]);row=await assign('friend',null,first,row.revision);const a=new Date(row.expires_at).getTime();row=await assign('friend',null,second,row.revision);assert.equal(new Date(row.expires_at).getTime()-a,3600000);
  });
  await t.test('RA-061 unsupported infinite expiries cannot break the browser date editor',async()=>{
   const row=await one('select * from public.cb_collab_access where project_id=$1 and user_id=$2',[p.id,users.friend]);for(const value of ['infinity','-infinity'])await assert.rejects(assign('friend',null,value,row.revision),/valid expiry/i);
  });
  await t.test('RA-071 RA-075 removal clears obsolete access and reinvitation gets current base rights',async()=>{
   const old=await one('select * from public.cb_collab_access where project_id=$1 and user_id=$2',[p.id,users.guest]);await assign('guest',allRole.id,'2000-01-01',old.revision);await q('select public.cb_remove_member($1,$2)',[p.id,users.guest]);assert.equal((await q('select * from public.cb_collab_access where project_id=$1 and user_id=$2',[p.id,users.guest])).rows.length,0);await db.exec('reset role');await q("insert into public.cb_members(project_id,user_id,role) values($1,$2,'guest')",[p.id,users.guest]);await as('guest');assert.deepEqual(await ctx(p.id),{owner:false,write:false,invite:false,finance:false,events:true});await as('owner');
  });
  await t.test('RA-078 archiving denies writes despite all custom scopes',async()=>{
   await db.exec('reset role');await q('update public.cb_projects set archived_at=now() where id=$1',[p.id]);await as('bride');const c=await ctx(p.id);assert.equal(c.write,false);assert.equal(c.invite,false);await assert.rejects(q("select * from public.cb_save_shared_task($1,'qa:archived',0,'Blocked','','2027-01-01','task','')",[p.id]),/denied/);await db.exec('reset role');await q('update public.cb_projects set archived_at=null where id=$1',[p.id]);await as('owner');
  });
  await t.test('RA-011 RA-012 RA-033 RA-034 owner base-role changes recalculate custom caps immediately',async()=>{
   let row=await one('select * from public.cb_collab_access where project_id=$1 and user_id=$2',[p.id,users.family]);await assign('family',allRole.id,null,row.revision);await q("select public.cb_set_project_member($1,$2,'planner',false)",[p.id,users.family]);await as('family');assert.equal((await ctx(p.id)).write,true);await assert.rejects(q("select public.cb_set_project_member($1,$2,'bride',true)",[p.id,users.family]),/owner/);await as('owner');await q("select public.cb_set_project_member($1,$2,'family',false)",[p.id,users.family]);await as('family');assert.equal((await ctx(p.id)).write,false);await as('owner');row=await one('select * from public.cb_collab_access where project_id=$1 and user_id=$2',[p.id,users.family]);await assign('family',null,null,row.revision);await as('family');assert.equal((await ctx(p.id)).events,true);assert.equal((await ctx(p.id)).write,false);await as('owner');
  });
  await t.test('RA-042 RA-043 RA-044 RA-045 explicit celebration membership cannot bypass the event scope',async()=>{
   const a=await one("select * from public.cb_save_project_event($1,'qa:restricted-a',0,'Restricted A','{}','restricted')",[p.id]),b=await one("select * from public.cb_save_project_event($1,'qa:restricted-b',0,'Restricted B','{}','restricted')",[p.id]);
   await as('family');assert.equal((await q('select * from public.cb_project_events where project_id=$1',[p.id])).rows.length,0);await as('owner');await q('select public.cb_set_event_member($1,$2,true)',[a.id,users.family]);await as('family');assert.deepEqual((await q('select id from public.cb_project_events where project_id=$1',[p.id])).rows.map(x=>x.id),[a.id]);await as('owner');const empty=await create('No event visibility'),old=await one('select * from public.cb_collab_access where project_id=$1 and user_id=$2',[p.id,users.family]);await assign('family',empty.id,null,old.revision);await as('family');assert.equal((await q('select * from public.cb_project_events where project_id=$1',[p.id])).rows.length,0);assert.equal((await one('select public.cb_project_event_access($1) value',[a.id])).value,false);assert.equal((await one('select public.cb_project_event_access($1) value',[b.id])).value,false);await as('owner');
  });
  await t.test('RA-038 independently assigned roles never cross wedding boundaries',async()=>{
   await db.exec('reset role');await q("insert into public.cb_members(project_id,user_id,role) values($1,$2,'family')",[other.id,users.family]);await as('other');const role=await create('Second wedding calendar',['events.read'],other.id);await assign('family',role.id,null,0,other.id);await as('family');assert.equal((await ctx(other.id)).events,true);assert.equal((await ctx(p.id)).events,false);assert.equal((await q('select * from public.cb_collab_roles where project_id=$1',[other.id])).rows.length,1);await as('owner');
  });
  await t.test('RA-055 RA-057 RA-058 invitation scope and privileged invitation caps are independently enforced',async()=>{
   await as('planner');await q("insert into public.cb_invites(project_id,email,role,created_by) values($1,'qaallowed@example.com','friend',$2)",[p.id,users.planner]);await assert.rejects(q("insert into public.cb_invites(project_id,email,role,created_by) values($1,'qaprivileged@example.com','bride',$2)",[p.id,users.planner]),/row-level security/);await as('owner');const role=await create('Planner without invitations',['events.read','planning.write']),old=await one('select * from public.cb_collab_access where project_id=$1 and user_id=$2',[p.id,users.planner]);await assign('planner',role.id,null,old.revision);await as('planner');await assert.rejects(q("insert into public.cb_invites(project_id,email,role,created_by) values($1,'qablocked@example.com','friend',$2)",[p.id,users.planner]),/row-level security/);await as('owner');
  });
  await t.test('RA-047 RA-048 RA-051 financial table reads disappear when either authority layer is removed',async()=>{
   let old=await one('select * from public.cb_collab_access where project_id=$1 and user_id=$2',[p.id,users.planner]);await assign('planner',allRole.id,null,old.revision);await as('planner');assert.equal((await q('select * from public.cb_project_finances where project_id=$1',[p.id])).rows.length,1);await as('owner');await q("select public.cb_set_project_member($1,$2,'planner',false)",[p.id,users.planner]);await as('planner');assert.equal((await q('select * from public.cb_project_finances where project_id=$1',[p.id])).rows.length,0);await as('owner');await q("select public.cb_set_project_member($1,$2,'planner',true)",[p.id,users.planner]);const noMoney=await create('Planning without finance',['events.read','planning.write']);old=await one('select * from public.cb_collab_access where project_id=$1 and user_id=$2',[p.id,users.planner]);await assign('planner',noMoney.id,null,old.revision);await as('planner');assert.equal((await q('select * from public.cb_project_finances where project_id=$1',[p.id])).rows.length,0);await as('owner');
  });
  await t.test('RA-025 role cap rejects the thirty-first role without damaging existing records',async()=>{
   let count=(await one('select count(*)::int count from public.cb_collab_roles where project_id=$1',[p.id])).count;while(count<30){await create('Capacity role '+count);count++;}await assert.rejects(create('Thirty-first role'),/30 custom roles/);assert.equal((await one('select count(*)::int count from public.cb_collab_roles where project_id=$1',[p.id])).count,30);
  });
  await t.test('RA-080 RA-085 direct table writes and unauthorized successful audit entries are blocked',async()=>{
   await as('friend');const count=(await one('select count(*)::int count from public.cb_project_activity where project_id=$1',[p.id])).count;await assert.rejects(q("update public.cb_collab_access set expires_at=null"),/permission denied/);await assert.rejects(assign('planner',null),/owner/);assert.equal((await one('select count(*)::int count from public.cb_project_activity where project_id=$1',[p.id])).count,count);await as('owner');const audit=(await q("select actor_id,project_id from public.cb_project_activity where action='Custom access role saved' and project_id=$1",[p.id])).rows;assert(audit.length>0);assert(audit.every(r=>r.actor_id===users.owner&&r.project_id===p.id));
  });
 }finally{await db.close();}
});
