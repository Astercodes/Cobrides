const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),Core=require('./auth-core');
const response=(data,status=200)=>({ok:status>=200&&status<300,status,json:async()=>data});
function tab({feedback,shared=new Map(),fetcher}={}){const sessions=new Map(),events={},redirects=[];let stopped=0,faithResets=0,classResets=0,legalResets=0,legalReminderResets=0,vowResets=0,serviceResets=0,professionalResets=0,experienceTaskResets=0,runShowResets=0,issueResets=0,costResets=0,sharingResets=0,playlistResets=0,experienceFileResets=0,songSharingResets=0,centralResets=0,documentResets=0;const context=vm.createContext({window:{CobrideyFeedback:feedback,addEventListener:(name,fn)=>{events[name]=fn;},CoBridesCloud:{stop(){stopped++;}},CoBridesPrivateFaith:{reset(){faithResets++;}},CoBridesPrivateClasses:{reset(){classResets++;}},CoBridesPrivateLegal:{reset(){legalResets++;}},CobrideyLegalReminders:{reset(){legalReminderResets++;}},CobrideyPrivateVows:{reset(){vowResets++;}},CobrideyExperienceService:{reset(){serviceResets++;}},CobrideyExperienceProfessionals:{reset(){professionalResets++;}},CobrideyExperienceTasks:{reset(){experienceTaskResets++;}},CobrideyExperienceRunShow:{reset(){runShowResets++;}},CobrideyExperienceIssues:{reset(){issueResets++;}},CobrideyExperienceCosts:{reset(){costResets++;}},CobrideyExperienceSharing:{reset(){sharingResets++;}},CobrideyExperiencePlaylist:{reset(){playlistResets++;}},CobrideyExperienceFiles:{reset(){experienceFileResets++;}},CobrideySongSharing:{reset(){songSharingResets++;}},CobrideyCentral:{reset(){centralResets++;}},CobrideyDocuments:{reset(){documentResets++;}}},CoBridesAuthCore:Core,sessionStorage:{getItem:k=>sessions.get(k)||null,setItem:(k,v)=>sessions.set(k,v),removeItem:k=>sessions.delete(k)},localStorage:{getItem:k=>shared.get(k)||null,setItem:(k,v)=>shared.set(k,v)},location:{pathname:'/journey.html',replace:value=>redirects.push(value)},AbortSignal,fetch:async(url,options)=>{if(url==='/api/workspace-config')return response({configured:true,url:'https://test.supabase.co',key:'sb_publishable_test'});if(fetcher)return fetcher(url,options);if(url==='/api/sign-out')return response({signedOut:true});return response(null,204);}});vm.runInContext(fs.readFileSync('auth-client.js','utf8'),context);return {auth:context.window.CoBridesAuth,sessions,events,redirects,stopped:()=>stopped,faithResets:()=>faithResets,classResets:()=>classResets,legalResets:()=>legalResets,legalReminderResets:()=>legalReminderResets,vowResets:()=>vowResets,serviceResets:()=>serviceResets,professionalResets:()=>professionalResets,experienceTaskResets:()=>experienceTaskResets,runShowResets:()=>runShowResets,issueResets:()=>issueResets,costResets:()=>costResets,sharingResets:()=>sharingResets,playlistResets:()=>playlistResets,experienceFileResets:()=>experienceFileResets,songSharingResets:()=>songSharingResets,centralResets:()=>centralResets,documentResets:()=>documentResets,shared};}
const session={access_token:'test-access',refresh_token:'test-refresh'};

test('switching account in another tab invalidates the old owner session and redirects',()=>{
 const shared=new Map(),owner=tab({shared}),planner=tab({shared});
 owner.auth.store({...session,user:{id:'owner'}});
 planner.auth.store({...session,access_token:'planner-token',user:{id:'planner'}});
 owner.events.storage({key:'cb-auth-account',newValue:shared.get('cb-auth-account')});
 assert.equal(owner.auth.read(),null);
 assert.equal(owner.redirects[0],'/login.html?signed_out=1');
 assert.equal(planner.auth.read().user.id,'planner');
});

test('cross-tab account switch blocks an owner write even before the storage event',async()=>{
 let writes=0;const shared=new Map(),owner=tab({shared,fetcher:async()=>{writes++;return response({});}}),planner=tab({shared});
 const account={...session,user:{id:'owner'}};owner.auth.store(account);
 planner.auth.store({...session,access_token:'planner-token',user:{id:'planner'}});
 await assert.rejects(owner.auth.request('/rest/v1/rpc/cb_save_shared_task',{title:'Unauthorized attempt'},account),e=>e.code==='CB_SESSION_CHANGED');
 assert.equal(writes,0);
});

test('a late owner response cannot render after a different tab signs in',async()=>{
 let finish;const shared=new Map(),pending=new Promise(r=>finish=r),owner=tab({shared,fetcher:async()=>pending}),planner=tab({shared});
 const account={...session,user:{id:'owner'}};owner.auth.store(account);
 const request=owner.auth.request('/rest/v1/cb_projects',null,account);await new Promise(r=>setImmediate(r));
 planner.auth.store({...session,access_token:'planner-token',user:{id:'planner'}});
 finish(response([{id:'private-owner-project'}]));
 await assert.rejects(request,e=>e.code==='CB_SESSION_CHANGED');
});

test('same-account sign-in in another tab preserves valid sessions',()=>{
 const shared=new Map(),a=tab({shared}),b=tab({shared});a.auth.store({...session,user:{id:'owner'}});
 b.auth.store({...session,access_token:'rotated',user:{id:'owner'}});
 assert.equal(a.auth.read().user.id,'owner');assert.equal(b.auth.read().user.id,'owner');
});

test('protected responses are discarded after logout even when the backend already replied',async()=>{let deliver;const pending=new Promise(r=>deliver=r),d=tab({fetcher:async url=>url.includes('/rest/v1/')?pending:url==='/api/sign-out'?response({signedOut:true}):response(null,204)});const account={...session,user:{id:'owner'}};d.auth.store(account);const job=d.auth.request('/rest/v1/cb_projects',null,account);await new Promise(r=>setImmediate(r));await d.auth.signOut();deliver(response([{id:'private-wedding'}]));await assert.rejects(job,e=>e.code==='CB_SESSION_CHANGED');});

test('account switching invalidates pending reads without interrupting same-account token rotation',async()=>{let deliver;const pending=new Promise(r=>deliver=r),d=tab({fetcher:async url=>url.includes('/rest/v1/')?pending:response({})});const account={...session,user:{id:'owner'}};d.auth.store(account);const job=d.auth.request('/rest/v1/cb_projects',null,account);await new Promise(r=>setImmediate(r));d.auth.store({...account,access_token:'rotated'});deliver(response([{id:'own-wedding'}]));assert.equal((await job)[0].id,'own-wedding');let next;const deferred=new Promise(r=>next=r),second=tab({fetcher:async()=>deferred});second.auth.store(account);const stale=second.auth.request('/rest/v1/cb_projects',null,account);await new Promise(r=>setImmediate(r));second.auth.store({...account,access_token:'other-token',user:{id:'other'}});next(response([{id:'old-account-wedding'}]));await assert.rejects(stale,e=>e.code==='CB_SESSION_CHANGED');assert.equal(second.auth.read().user.id,'other');});

test('cross-tab logout epoch rejects a delayed response before a storage event is delivered',async()=>{let deliver;const shared=new Map(),pending=new Promise(r=>deliver=r),d=tab({shared,fetcher:async()=>pending});const account={...session,user:{id:'owner'}};d.auth.store(account);const job=d.auth.request('/rest/v1/cb_tasks',null,account);await new Promise(r=>setImmediate(r));shared.set('cb-auth-logout','another-tab-logout');deliver(response([{title:'Private task'}]));await assert.rejects(job,e=>e.code==='CB_SESSION_CHANGED');});

test('a request from a previous identity is blocked before it reaches protected data',async()=>{let sent=0;const d=tab({fetcher:async()=>{sent++;return response({});}}),account={...session,user:{id:'owner'}};d.auth.store(account);d.auth.store({...account,access_token:'new-account',user:{id:'other'}}); // The portal identity also needs to agree with the request session.
// A request started before the configuration response must be fenced at the await boundary.
const job=d.auth.request('/rest/v1/cb_profiles',null,d.auth.read());d.auth.store({...account,access_token:'third-account',user:{id:'third'}});await assert.rejects(job,e=>e.code==='CB_SESSION_CHANGED');assert.equal(sent,0);});

test('account-context preferences cannot arrive after logout',async()=>{let deliver;const pending=new Promise(r=>deliver=r),d=tab({fetcher:async url=>url==='/api/account-context'?pending:url==='/api/sign-out'?response({signedOut:true}):response(null,204)});const account={...session,user:{id:'owner'}};d.auth.store(account);const job=d.auth.accountContext(account);await new Promise(r=>setImmediate(r));await d.auth.signOut();deliver(response({userId:'owner',seedDemo:true}));await assert.rejects(job,e=>e.code==='CB_SESSION_CHANGED');});

test('reusing a signed-out or different-account session cannot start a data request',async()=>{let sent=0;const d=tab({fetcher:async()=>{sent++;return response({});}}),account={...session,user:{id:'owner'}};await assert.rejects(d.auth.request('/rest/v1/cb_projects',null,account),e=>e.code==='CB_SESSION_CHANGED');d.auth.store({...account,user:{id:'other'},access_token:'other'});await assert.rejects(d.auth.request('/storage/v1/object/sign/cb-documents/owner/file',{},account),e=>e.code==='CB_SESSION_CHANGED');assert.equal(sent,0);});

test('explicit account replacement preserves the current invitation and sign-in intent',()=>{const d=tab();d.auth.store({...session,user:{id:'first'}});d.sessions.set('cb-pending-invite','new-invitation');d.sessions.set('cb-auth-intent','new-sign-in');const before=d.stopped();d.auth.store({...session,access_token:'second-token',user:{id:'second'}});assert.equal(d.sessions.get('cb-pending-invite'),'new-invitation');assert.equal(d.sessions.get('cb-auth-intent'),'new-sign-in');assert(d.stopped()>before);assert.equal(d.auth.read().user.id,'second');});

test('a late mutation response is fenced without automatically repeating the write',async()=>{let finish,sent=0;const pending=new Promise(r=>finish=r),d=tab({fetcher:async url=>{if(url.includes('/rest/v1/')){sent++;return pending;}return url==='/api/sign-out'?response({signedOut:true}):response(null,204);}}),account={...session,user:{id:'owner'}};d.auth.store(account);const write=d.auth.request('/rest/v1/rpc/cb_save_shared_task',{title:'My task'},account);await new Promise(r=>setImmediate(r));await d.auth.signOut();finish(response({id:'accepted-task'}));await assert.rejects(write,e=>e.code==='CB_SESSION_CHANGED');assert.equal(sent,1);});
test('sign-out clears authentication and in-progress intents even when remote cleanup fails',async()=>{const d=tab({fetcher:async()=>response({message:'offline'},503)});d.auth.store(session);for(const key of ['cb-auth-intent','cb-auth-verifier','cb-pending-invite'])d.sessions.set(key,'old');d.shared.set('furbrides-v1:owner','planning-record');const result=await d.auth.signOut();assert.equal(result.serverCleared,false);assert.equal(d.auth.read(),null);assert.equal(await d.auth.current(),null);assert(!d.sessions.has('cb-auth-intent'));assert(!d.sessions.has('cb-auth-verifier'));assert.equal(d.shared.get('furbrides-v1:owner'),'planning-record');assert(d.stopped()>0);});
test('sign-out invalidates sessions in other tabs and redirects their protected workspaces',async()=>{const shared=new Map(),a=tab({shared}),b=tab({shared});a.auth.store(session);b.auth.store(session);await a.auth.signOut();b.events.storage({key:'cb-auth-logout',newValue:shared.get('cb-auth-logout')});assert.equal(b.auth.read(),null);assert.equal(b.redirects[0],'/login.html?signed_out=1');assert.equal(await b.auth.current(),null);});
test('late session verification cannot restore authentication after sign-out',async()=>{let resolveUser;const userPending=new Promise(resolve=>{resolveUser=resolve;}),d=tab({fetcher:async url=>url.endsWith('/user')?userPending:url==='/api/sign-out'?response({signedOut:true}):response(null,204)});d.auth.store(session);const check=d.auth.current();await new Promise(resolve=>setImmediate(resolve));await d.auth.signOut();resolveUser(response({id:'u',email:'u@example.com',email_confirmed_at:'2026-10-18'}));assert.equal(await check,null);assert.equal(d.auth.read(),null);});
test('a fresh explicit login works after logout without accepting an older tab session',async()=>{const shared=new Map(),a=tab({shared}),b=tab({shared});a.auth.store(session);b.auth.store(session);await a.auth.signOut();assert.equal(b.auth.read(),null);a.auth.store({...session,access_token:'new-login'});assert.equal(a.auth.read().access_token,'new-login');});

test('parallel session checks share one verification without caching later checks',async()=>{let checks=0,resolve;const pending=new Promise(r=>resolve=r),d=tab({fetcher:async url=>{if(url.endsWith('/user')){checks++;await pending;return response({id:'u',email:'u@example.com',email_confirmed_at:'2026-10-18'});}return response({});}});d.auth.store(session);const jobs=Array.from({length:25},()=>d.auth.current());await new Promise(r=>setImmediate(r));assert.equal(checks,1);resolve();const results=await Promise.all(jobs);assert(results.every(s=>s.user.id==='u'));await d.auth.current();assert.equal(checks,2);});

test('sign-out clears owner-only spiritual progress caches',async()=>{const d=tab();d.auth.store(session);const before=d.faithResets();await d.auth.signOut();assert(d.faithResets()>before);});

test('sign-out clears private class attendance caches',async()=>{const d=tab();d.auth.store(session);const before=d.classResets();await d.auth.signOut();assert(d.classResets()>before);});

test('sign-out clears private legal progress caches',async()=>{const d=tab();d.auth.store(session);const before=d.legalResets();await d.auth.signOut();assert(d.legalResets()>before);});

test('sign-out closes private documentation reminder views',async()=>{const d=tab();d.auth.store(session);const before=d.legalReminderResets();await d.auth.signOut();assert(d.legalReminderResets()>before);});

test('sign-out clears private vow drafts and pending autosaves',async()=>{const d=tab();d.auth.store(session);const before=d.vowResets();await d.auth.signOut();assert(d.vowResets()>before);});

test('sign-out closes permission-restricted guest service summaries',async()=>{const d=tab();d.auth.store(session);const before=d.serviceResets();await d.auth.signOut();assert(d.serviceResets()>before);});

test('sign-out closes experience professional connection views',async()=>{const d=tab();d.auth.store(session);const before=d.professionalResets();await d.auth.signOut();assert(d.professionalResets()>before);});

test('sign-out closes experience task linking forms',async()=>{const d=tab();d.auth.store(session);const before=d.experienceTaskResets();await d.auth.signOut();assert(d.experienceTaskResets()>before);});

test('sign-out clears run-of-show coordination views',async()=>{const d=tab();d.auth.store(session);const before=d.runShowResets();await d.auth.signOut();assert(d.runShowResets()>before);});

test('sign-out clears shared issue reporting views',async()=>{const d=tab();d.auth.store(session);const before=d.issueResets();await d.auth.signOut();assert(d.issueResets()>before);});

test('sign-out clears permission-restricted experience budgets',async()=>{const d=tab();d.auth.store(session);const before=d.costResets();await d.auth.signOut();assert(d.costResets()>before);});

test('sign-out closes personal experience sharing previews',async()=>{const d=tab();d.auth.store(session);const before=d.sharingResets();await d.auth.signOut();assert(d.sharingResets()>before);});

test("sign out clears the shared playlist",async()=>{const t=tab();await t.auth.signOut();assert.equal(t.playlistResets(),1);});

test("sign out clears shared service file views",async()=>{const t=tab();await t.auth.signOut();assert.equal(t.experienceFileResets(),1);});

test("sign out clears private song sharing previews",async()=>{const t=tab();await t.auth.signOut();assert.equal(t.songSharingResets(),1);});

test("sign out clears Central totals and pending refreshes",async()=>{const t=tab();await t.auth.signOut();assert.equal(t.centralResets(),1);});

test("sign out clears the document editor and pending autosaves",async()=>{const t=tab();await t.auth.signOut();assert.equal(t.documentResets(),1);});

test('request feedback always finishes after response parsing or a network error',async()=>{for(const fail of [false,true]){let starts=0,ends=0;const h=tab({feedback:{network(){starts++;return()=>ends++;}},fetcher:async()=>{if(fail)throw Error('Network interrupted');return response({ok:true});}});if(fail)await assert.rejects(h.auth.request('/rest/v1/rpc/test'),/Network interrupted/);else assert.equal((await h.auth.request('/rest/v1/rpc/test')).ok,true);assert.equal(starts,1);assert.equal(ends,1);}});
