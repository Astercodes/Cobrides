process.env.TZ='America/New_York';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{randomUUID}=require('node:crypto');
const clientSource=fs.readFileSync('collaboration-access.js','utf8');
test('Feature 10 production role handlers round-trip through PostgreSQL',{skip:!process.env.CB_PGLITE_PATH},async t=>{
 const {PGlite}=require(process.env.CB_PGLITE_PATH),db=new PGlite(),owner=randomUUID(),planner=randomUUID();let project,role,access;
 const q=(sql,args)=>db.query(sql,args),one=async(sql,args)=>(await q(sql,args)).rows[0];
 const actor=async id=>{await db.exec('reset role');await q("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:id,email:(id===owner?'owner':'planner')+'@example.com'})]);await db.exec('set role authenticated');};
 const deferred=()=>{let resolve;return {promise:new Promise(r=>resolve=r),resolve:v=>resolve(v)};};
 function client({kind='role',row=role,values={},request}={}){
  row=row?JSON.parse(JSON.stringify(row)):row;
  const events={},state={html:'',closed:false,renders:0,values:{title:row?.title||'Retry role',grant:row?.grants||['events.read'],role:role?.id||'',expires:'',...values}},button={disabled:false,isConnected:true},status={textContent:''};let form;
  const context=vm.createContext({window:{},document:{addEventListener:(n,f)=>events[n]=f,querySelector:()=>null},collabPeople(){},rolesPage(){},wpCanWrite(){},wpCanInvite(){},wpRefresh:async()=>{},wpRemote:[],location:{hash:'#other'},CoBridesIdentity:{user:{id:owner}},activeProject:()=>({id:'local'}),render:()=>state.renders++,escapeHTML:x=>String(x??''),field:()=>'<input>',FormData:class{get(k){return state.values[k];}getAll(k){return state.values[k]||[];}},wpRequest:async(path,body)=>{
   if(request)return request(path,body);
   if(path.endsWith('cb_collab_context'))return (await one('select public.cb_collab_context($1) v',[body.p_project])).v;
   if(path.endsWith('cb_save_collab_role'))return one('select * from public.cb_save_collab_role($1,$2,$3,$4,$5)',[body.p_project,body.p_id,body.p_revision,body.p_title,body.p_grants]);
   if(path.endsWith('cb_assign_collab_role'))return one('select * from public.cb_assign_collab_role($1,$2,$3,$4,$5)',[body.p_project,body.p_user,body.p_role,body.p_expires,body.p_revision]);
   throw Error('Unexpected path '+path);
  }});
  vm.runInContext(clientSource,context);context.seed={project:{id:project.id},localId:'local',roles:row&&kind==='role'?[row]:[role],access:kind==='assignment'?[row]:[],members:[{user_id:planner,display_name:'Synthetic planner'}]};context.capture=html=>state.html=html;
  vm.runInContext('caData=seed;caDialog=(title,body)=>capture(body)',context);
  vm.runInContext(kind==='role'?`caRoleEditor(${JSON.stringify(row?.id||'')})`:`caAssignmentEditor(${JSON.stringify(planner)})`,context);
  const attr=name=>state.html.match(new RegExp('data-'+name+'="([^"]*)"'))?.[1]||'';
  const dialog={dataset:{project:project.id,user:owner},close(){state.closed=true;}};
  form={dataset:{caForm:kind,id:kind==='role'?row?.id||'':planner,revision:attr('revision'),expiresAt:attr('expires-at'),expiresInput:attr('expires-input')},isConnected:true,closest:()=>dialog,querySelector:s=>s.includes('status')?status:button};
  return {state,status,context,form,submit:()=>events.submit({target:form,preventDefault(){}})};
 }
 try{
  await db.exec(`create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;grant usage on schema auth,public to authenticated;`);
  await q('insert into auth.users values($1,$2,now()),($3,$4,now())',[owner,'owner@example.com',planner,'planner@example.com']);
  for(const name of ['collaboration','accounts','wedding-projects','shared-planning','team-invitation-roles','collaboration-access','roles-access-reliability'])await db.exec(fs.readFileSync('supabase/'+name+'.sql','utf8'));
  await actor(owner);project=await one("select * from public.cb_create_wedding_project('qa:roundtrip','Synthetic access test','{}',0,'USD')");
  await db.exec('reset role');await q("insert into public.cb_members(project_id,user_id,role) values($1,$2,'planner')",[project.id,planner]);await actor(owner);
  role=await one("select * from public.cb_save_collab_role($1,null,0,'Roundtrip role',array['events.read'])",[project.id]);
  access=await one('select * from public.cb_assign_collab_role($1,$2,$3,null,0)',[project.id,planner,role.id]);
  await t.test('RA-021 duplicate create through the real handler is idempotent and differing scopes give a useful error',async()=>{
   const before=await one('select count(*)::int n from public.cb_collab_roles where project_id=$1',[project.id]);
   const same=client({row:null,values:{title:role.title,grant:role.grants}});await same.submit();assert(same.state.closed);assert.equal((await one('select count(*)::int n from public.cb_collab_roles where project_id=$1',[project.id])).n,before.n);
   const different=client({row:null,values:{title:role.title,grant:[]}});await different.submit();assert(!different.state.closed);assert.match(different.status.textContent,/already exists/i);
  });
  await t.test('RA-027 two independent editors preserve the winning role and report the stale conflict',async()=>{
   const a=client({values:{title:'Winning role'}}),b=client({values:{title:'Losing role'}});await a.submit();await b.submit();assert(a.state.closed);assert(!b.state.closed);assert.match(b.status.textContent,/changed|reload|conflict/i);role=await one('select * from public.cb_collab_roles where id=$1',[role.id]);assert.equal(role.title,'Winning role');
  });
  await t.test('RA-035 stale assignment editor cannot overwrite the winning expiry',async()=>{
   const a=client({kind:'assignment',row:access,values:{expires:'2099-06-01T12:00'}}),b=client({kind:'assignment',row:access,values:{expires:'2099-07-01T12:00'}});await a.submit();await b.submit();assert(a.state.closed);assert(!b.state.closed);assert.match(b.status.textContent,/changed|reload|conflict/i);access=await one('select * from public.cb_collab_access where project_id=$1 and user_id=$2',[project.id,planner]);assert.equal(new Date(access.expires_at).getUTCMonth(),5);
  });
  await t.test('RA-036 double-submit while permission check is pending issues one mutation',async()=>{
   const gate=deferred();let mutations=0;const c=client({request:async(path)=>{if(path.endsWith('cb_collab_context')){await gate.promise;return {owner:true};}mutations++;return role;}});const first=c.submit(),second=c.submit();gate.resolve();await Promise.all([first,second]);assert.equal(mutations,1);assert(c.state.closed);
  });
  for(const kind of ['role','assignment'])await t.test('RA-083 lost acknowledgement after '+kind+' commit can retry without a second revision or audit',async()=>{
   let drop=true;const row=kind==='role'?role:access,c=client({kind,row,values:kind==='role'?{title:'Acknowledged role'}:{expires:'2099-08-01T12:00'},request:async(path,b)=>{
    if(path.endsWith('cb_collab_context'))return {owner:true};
    const result=kind==='role'?await one('select * from public.cb_save_collab_role($1,$2,$3,$4,$5)',[b.p_project,b.p_id,b.p_revision,b.p_title,b.p_grants]):await one('select * from public.cb_assign_collab_role($1,$2,$3,$4,$5)',[b.p_project,b.p_user,b.p_role,b.p_expires,b.p_revision]);
    if(drop){drop=false;throw Error('Connection interrupted after commit');}return result;
   }});
   await c.submit();assert(!c.state.closed);assert.match(c.status.textContent,/interrupted/);const count=await one('select count(*)::int n from public.cb_project_activity where project_id=$1',[project.id]);await c.submit();assert(c.state.closed);assert.equal((await one('select count(*)::int n from public.cb_project_activity where project_id=$1',[project.id])).n,count.n);
   if(kind==='role'){role=await one('select * from public.cb_collab_roles where id=$1',[role.id]);assert.equal(role.revision,row.revision+1);}else{access=await one('select * from public.cb_collab_access where project_id=$1 and user_id=$2',[project.id,planner]);assert.equal(access.revision,row.revision+1);}
  });
  await t.test('RA-084 account changes during awaited permission check prevent mutation',async()=>{
   const gate=deferred();let mutations=0;const c=client({request:async path=>{if(path.endsWith('cb_collab_context')){await gate.promise;return {owner:true};}mutations++;}});const pending=c.submit();c.context.CoBridesIdentity.user={id:planner};gate.resolve();await pending;assert.equal(mutations,0);assert.match(c.status.textContent,/account changed/i);
  });
  await t.test('RA-061 future expiry saved by the real handler is active and clear-date restores ongoing access',async()=>{
   const c=client({kind:'assignment',row:access,values:{expires:'2099-09-01T12:00'}});await c.submit();assert(c.state.closed);await actor(planner);assert.equal((await one('select public.cb_member($1) v',[project.id])).v,true);await actor(owner);access=await one('select * from public.cb_collab_access where project_id=$1 and user_id=$2',[project.id,planner]);const clear=client({kind:'assignment',row:access});await clear.submit();assert(clear.state.closed);access=await one('select * from public.cb_collab_access where project_id=$1 and user_id=$2',[project.id,planner]);assert.equal(access.expires_at,null);
  });
  await t.test('RA-067 repeated DST hour survives editor to PostgreSQL to editor without shifting',async()=>{
   access=await one("select * from public.cb_assign_collab_role($1,$2,$3,'2027-11-07T01:30:00-05:00',$4)",[project.id,planner,role.id,access.revision]);
   const c=client({kind:'assignment',row:access});c.state.values.expires=vm.runInContext('caExpiryInput(seed.access[0].expires_at)',c.context);const instant=new Date(access.expires_at).getTime();await c.submit();assert(c.state.closed);access=await one('select * from public.cb_collab_access where project_id=$1 and user_id=$2',[project.id,planner]);assert.equal(new Date(access.expires_at).getTime(),instant);
  });
  await t.test('RA-060 an invitation form and revoke button opened before scope removal cannot use old authority',async()=>{
   await actor(owner);const invitationRole=await one("select * from public.cb_save_collab_role($1,null,0,'Inviting planner',array['events.read','team.invite'])",[project.id]);
   access=await one('select * from public.cb_assign_collab_role($1,$2,$3,null,$4)',[project.id,planner,invitationRole.id,access.revision]);
   await actor(planner);const oldInvite=await one("insert into public.cb_invites(project_id,email,role,created_by) values($1,'old@example.com','friend',$2) returning id",[project.id,planner]);
   const handlers={},status={textContent:''},button={disabled:false,isConnected:true},form={id:'sh-invite',dataset:{shUser:planner,shContextProject:project.id},querySelector:()=>button};
   const c=vm.createContext({document:{addEventListener:(n,f)=>handlers[n]=f},sharedSession:{user:{id:planner}},CoBridesIdentity:{user:{id:planner}},sharedProject:project.id,sharedStatus:status,FormData:class{*[Symbol.iterator](){yield ['email','blocked@example.com'];yield ['role','friend'];}},shRequest:async(path,b)=>{
    if(path.endsWith('cb_invites'))return (await q('insert into public.cb_invites(project_id,email,role,created_by) values($1,$2,$3,$4) returning *',[b.project_id,b.email,b.role,b.created_by])).rows;
    if(path.endsWith('cb_revoke_invite'))return q('select public.cb_revoke_invite($1)',[b.invite_id]);throw Error('Unexpected '+path);
   },shRender:async()=>{throw Error('Denied operations must not render success');}});
   const source=fs.readFileSync('collaborate.js','utf8');for(const prefix of ["document.addEventListener('submit'","document.addEventListener('click'"])vm.runInContext(source.split('\n').find(l=>l.startsWith(prefix)),c);
   await actor(owner);access=await one('select * from public.cb_assign_collab_role($1,$2,$3,null,$4)',[project.id,planner,role.id,access.revision]);await actor(planner);
   await handlers.submit({target:form,preventDefault(){}});assert.match(status.textContent,/row-level security|denied/i);assert.equal((await q("select * from public.cb_invites where email='blocked@example.com'")).rows.length,0);
   const revoke={dataset:{shRevoke:oldInvite.id,shContextProject:project.id,shUser:planner},hasAttribute:()=>false};await handlers.click({target:{closest:()=>revoke}});assert.match(status.textContent,/denied|access|owner|cannot be revoked/i);await actor(owner);assert.equal((await one('select revoked from public.cb_invites where id=$1',[oldInvite.id])).revoked,false);
  });
  await t.test('RA-003 RA-008 every supported base role renders only actions allowed by current PostgreSQL context',async()=>{
   const source=fs.readFileSync('collaborate.js','utf8'),render=source.split('\n').find(l=>l.startsWith('async function shRender('));
   await actor(owner);access=await one('select * from public.cb_assign_collab_role($1,$2,null,null,$3)',[project.id,planner,access.revision]);
   for(const base of ['bride','planner','partner','family','sibling','friend','bridal-party','vendor','guest']){
    await actor(owner);await q('select public.cb_set_project_member($1,$2,$3,false)',[project.id,planner,base]);await actor(planner);
    const permissions=(await one('select public.cb_collab_context($1) v',[project.id])).v,root={innerHTML:'',querySelectorAll:()=>[]};
    const c=vm.createContext({sharedRenderVersion:0,sharedSession:{user:{id:planner}},CoBridesIdentity:{user:{id:planner}},sharedProject:project.id,sharedProjects:[project],sharedEmail:'planner@example.com',sharedRoot:root,shEscape:String,URLSearchParams,location:{search:''},document:{querySelector:()=>({})},CoBridesChat:{mount(){}},shRequest:async path=>{
     if(path.includes('cb_members?'))return(await q('select * from public.cb_members where project_id=$1',[project.id])).rows;
     if(path.includes('cb_tasks?'))return(await q('select * from public.cb_tasks where project_id=$1',[project.id])).rows;
     if(path.includes('cb_invites?'))return(await q('select * from public.cb_invites where project_id=$1',[project.id])).rows;
     if(path.endsWith('cb_collab_context'))return permissions;
     if(path.endsWith('cb_home_workspace')||path.endsWith('cb_travel_workspace'))return null;
     if(path.endsWith('cb_chat_action_sources'))return [];throw Error('Unexpected '+path);
    }});vm.runInContext(render,c);await c.shRender();
    assert.equal(root.innerHTML.includes('id="sh-project-details"'),permissions.write,base+' project edits');
    assert.equal(root.innerHTML.includes('id="sh-invite"'),permissions.invite,base+' invitations');
    assert.equal(root.innerHTML.includes('>Shared expense ledger</a>'),permissions.finance,base+' financial link');
    assert(!root.innerHTML.includes('data-sh-remove='),base+' owner membership controls');
   }await actor(owner);
  });
  await t.test('RA-069 a successful auth-client token renewal does not restore an expired wedding',async()=>{
   await actor(owner);await q("select public.cb_set_project_member($1,$2,'planner',false)",[project.id,planner]);access=await one("select * from public.cb_assign_collab_role($1,$2,null,'2000-01-01',$3)",[project.id,planner,access.revision]);
   const sessionMap=new Map(),localMap=new Map(),storage=m=>({getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)}),response=(data,status=200)=>({ok:status>=200&&status<300,status,json:async()=>data});let renewals=0,verified=0;
   const c=vm.createContext({window:{addEventListener(){},CoBridesIdentity:{user:{id:planner}}},CoBridesAuthCore:require('./auth-core'),sessionStorage:storage(sessionMap),localStorage:storage(localMap),location:{pathname:'/collaborate.html'},AbortSignal,fetch:async(url,options)=>{
    if(url==='/api/workspace-config')return response({configured:true,url:'https://synthetic.example',key:'synthetic-public-key'});
    if(url.endsWith('/auth/v1/user')){verified++;return options.headers.Authorization==='Bearer old-synthetic-token'?response({message:'Expired token'},401):response({id:planner,email:'planner@example.com',email_confirmed_at:'2026-01-01'});}
    if(url.includes('/auth/v1/token?')){renewals++;return response({access_token:'renewed-synthetic-token',refresh_token:'synthetic-refresh',user:{id:planner}});}
    if(url.includes('/rest/v1/cb_projects?')){await actor(planner);return response((await q('select * from public.cb_projects where id=$1',[project.id])).rows);}
    throw Error('Unexpected '+url);
   }});vm.runInContext(fs.readFileSync('auth-client.js','utf8'),c);const auth=c.window.CoBridesAuth;auth.store({access_token:'old-synthetic-token',refresh_token:'synthetic-refresh',user:{id:planner}});const renewed=await auth.current();assert.equal(renewals,1);assert.equal(verified,2);assert.equal(renewed.user.id,planner);assert.equal((await auth.request('/rest/v1/cb_projects?select=*',null,renewed)).length,0);await actor(owner);
  });
  await t.test('RA-046 authorized project refresh feeds search, calendar and summaries without former financial data',async()=>{
   await actor(owner);access=await one('select * from public.cb_assign_collab_role($1,$2,null,null,$3)',[project.id,planner,access.revision]);await q("select public.cb_set_project_member($1,$2,'planner',true)",[project.id,planner]);await db.exec('reset role');await q('update public.cb_project_finances set budget=54321 where project_id=$1',[project.id]);await actor(owner);
   const local={id:'local',title:project.title,sharedProjectId:project.id,phases:[],candidateDates:[],budget:0},state={projects:[local],activeProjectId:'local',platformSettings:{timeZone:'UTC'},recordLinks:[]},XC=require('./platform-core');for(const key of Object.keys(XC.schemas))state[key]??=[];
   const c=vm.createContext({state,CoBridesIdentity:{user:{id:planner}},CoBridesCloud:{demoMode:false,save(){}},location:{hash:'#other'},document:{querySelector:()=>null},wpBusy:false,wpRemote:[],wpFinances:[],wpMemberships:[],wpTaskTotals:[],wpLastError:'',wpAccountStamp:()=>({}),wpAccountCurrent:()=>true,wpNamespace:()=> 'bride:personal:',wpRole:p=>p.owner_id===planner?'owner':'planner',wpFetchTaskTotals:async()=>(await q('select id,project_id,local_ref,done from public.cb_tasks')).rows,wpRequest:async route=>{
    const table=route.match(/\/rest\/v1\/(cb_[a-z_]+)\?/)[1];assert(['cb_projects','cb_project_finances','cb_members','cb_project_links'].includes(table));return(await q('select * from public.'+table)).rows;
   }});vm.runInContext(fs.readFileSync('wedding-projects.js','utf8').split('\n').filter(l=>l.startsWith('async function wpRefreshWork(')||l.startsWith(' for(const remote of projects)')||l.startsWith(' for(const local of state.projects)')||l.startsWith(" wpLastError=''")||l.startsWith(' }catch(error){wpLastError=')).join('\n'),c);
   await actor(planner);await c.wpRefreshWork(false);assert.equal(local.budget,54321);
   await actor(owner);await q("select public.cb_set_project_member($1,$2,'planner',false)",[project.id,planner]);await actor(planner);await c.wpRefreshWork(false);assert.equal(local.budget,0);assert.equal(local.sharedFinancialAccess,false);assert.equal(vm.runInContext('wpFinances.length',c),0);
   const index=XC.index(state,'local',true),search=XC.search(index,'54321'),calendar=XC.calendar(state,'local',{schedule:()=>new Map()},{nextDue:()=>''});assert.equal(search.length,0);assert(!JSON.stringify(index).includes('54321'));assert(!JSON.stringify(calendar).includes('54321'));assert.equal(vm.runInContext('wpTaskTotals.length',c),0);await actor(owner);
  });
 }finally{await db.close();}
});

test('RA-084 deferred production role loaders discard late account, project and render-version responses',async()=>{
 for(const change of ['account','project','version','detached']){
  let release;const pending=new Promise(r=>release=r),host={isConnected:true,innerHTML:'new workspace'},identity={user:{id:'owner'}};let local={id:'first'};const context=vm.createContext({document:{getElementById:()=>host},CoBridesIdentity:identity,activeProject:()=>local,wpEnsure:async()=>({id:'first'}),wpRequest:async path=>{if(path.endsWith('cb_collab_context')){await pending;return {owner:true};}return [];},wpTeamMembers:async()=>[],escapeHTML:String});
  vm.runInContext('let caVersion=1,caData=null;'+clientSource.split('\n').find(l=>l.startsWith('async function caLoad(')),context);const load=context.caLoad('roles','target',1);
  if(change==='account')identity.user={id:'someone-else'};if(change==='project')local={id:'second'};if(change==='version')vm.runInContext('caVersion++',context);if(change==='detached')host.isConnected=false;release();await load;assert.equal(host.innerHTML,'new workspace',change);assert.equal(vm.runInContext('caData',context),null,change);
 }
});
