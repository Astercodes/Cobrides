const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('collaboration-access.js','utf8');
test('directory ignores late success and failure after account or project changes',async()=>{
 for(const change of ['account','project'])for(const failure of [false,true]){
  let resolve,reject;const host={isConnected:true,innerHTML:'unchanged'};
  const c=vm.createContext({document:{getElementById:()=>host},CoBridesIdentity:{user:{id:'owner'}},currentProject:'local',activeProject:()=>({id:c.currentProject}),caVersion:1,wpEnsure:()=>new Promise((a,b)=>{resolve=a;reject=b}),wpRequest:async()=>[],wpTeamMembers:async()=>[],caPeopleMarkup:()=>'<p>PRIVATE</p>',escapeHTML:String});
  vm.runInContext(source.split('\n').find(x=>x.startsWith('async function caLoad(')),c);
  const pending=c.caLoad('people','host',1);if(change==='account')c.CoBridesIdentity.user.id='other';else c.currentProject='other';
  if(failure)reject(Error('PRIVATE database error'));else resolve({id:'remote'});await pending;assert.equal(host.innerHTML,'unchanged');
 }
});
test('stakeholder cards escape user input and restricted users get no edit controls',()=>{
 const c=vm.createContext({caData:{people:[{id:'id',title:'<script>alert(1)</script>',email:'<img src=x>',phone:'<svg onload=x>',relationship:'<b>Planner</b>',responsibilities:'<iframe>',account_status:'Not connected'}],context:{invite:false}},escapeHTML:s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),collaborationInitials:()=>'<x>'});
 vm.runInContext(source.split('\n').find(x=>x.startsWith('function caPeopleMarkup(')),c);const html=c.caPeopleMarkup();for(const tag of ['<script','<img','<svg','<iframe','<b>'])assert(!html.includes(tag));assert(!html.includes('data-ca-contact'));assert(html.includes('Not connected'));
});
test('contact submit normalizes identity, rejects blanks and blocks double-clicks',async()=>{
 const start=source.indexOf("document.addEventListener('submit'"),end=source.indexOf("if(['#people'",start);const handlerSource=source.slice(start,end);
 for(const blank of [false,true]){
  let submit,release,posts=0;const status={textContent:''},button={isConnected:true,disabled:false},dialog={dataset:{project:'remote',user:'owner'},close(){}};
  const form={dataset:{caForm:'contact',ref:'stable'},isConnected:true,closest:()=>dialog,querySelector:s=>s.includes('status')?status:button};
  const values=new Map([['title',blank?'   ':'  Kẹ́mi  '],['email','  Kemi+Bride@Example.com '],['phone','00123'],['relationship','Friend'],['responsibilities','Transport']]);
  const c=vm.createContext({document:{addEventListener:(kind,fn)=>submit=fn},caData:{project:{id:'remote'},localId:'local',people:[]},CoBridesIdentity:{user:{id:'owner'}},activeProject:()=>({id:'local'}),FormData:class{get(k){return values.get(k)}},render(){},wpRequest:async(path,body)=>{if(path.endsWith('cb_collab_context'))return {invite:true};posts++;assert.equal(body.p_email,'kemi+bride@example.com');assert.equal(body.p_title,'Kẹ́mi');return new Promise(r=>release=r);}});
  vm.runInContext(handlerSource,c);const event={target:form,preventDefault(){}};const first=submit(event);await new Promise(r=>setImmediate(r));await submit(event);assert.equal(posts,blank?0:1);if(!blank)release({});await first;assert.equal(button.disabled,false);assert.equal(form.dataset.caSaving,undefined);if(blank)assert.match(status.textContent,/name/);
 }
});
