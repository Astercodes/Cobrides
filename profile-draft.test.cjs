const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync('app.js','utf8');
const draftSource=source.slice(source.indexOf('const profileDraftKey='),source.indexOf('function profile(){'));
function draft(owner,storage=new Map()){
 const events={},formValues={name:'Test Bride',partner:'',location:'',guestCount:'80',style:'Unsaved style',traditions:'',priorities:'',celebrations:''},status={textContent:''};let picked=0;
 const context=vm.createContext({journeyStorageKey:owner,CobrideyProfileCore:require('./profile-core'),sessionStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},document:{addEventListener:(k,f)=>events[k]=f,querySelector:s=>s==='[data-profile-photo]'?{click(){picked++;}}:status},window:{addEventListener:(k,f)=>events[k]=f,CoBridesCloud:{status:()=>({pending:false})}},CoBridesIdentity:{user:{id:owner}},CoBridesAuth:{read:()=>({user:{id:owner}})}});
 vm.runInContext(draftSource,context);
 return {storage,events,formValues,status,context,input(){events.input({target:{closest:()=>({elements:{namedItem:k=>({value:formValues[k]})}})}});},value:()=>vm.runInContext('profileDraft',context),picked:()=>picked};
}
test('unsaved edits update status and survive reinitialization in the same account',()=>{
 const a=draft('bride-a');a.input();assert.match(a.status.textContent,/Unsaved changes/);
 const reopened=draft('bride-a',a.storage);assert.equal(reopened.value().style,'Unsaved style');
 const other=draft('bride-b',a.storage);assert.equal(other.value(),null);
});
test('draft reset clears both in-memory edits and stored draft',()=>{
 const a=draft('bride-a');a.input();a.context.window.CobrideyProfileDraft.reset();assert.equal(a.value(),null);assert.equal(a.storage.size,0);
});
test('native upload button invokes the file input without a custom keyboard handler',()=>{
 const a=draft('bride-a');a.events.click({target:{closest:()=>({})}});assert.equal(a.picked(),1);
 assert.match(source,/<button[^>]*type="button" data-profile-photo-open>/);
});
test('saving and error states do not falsely report a confirmed cloud save',()=>{
 const a=draft('bride-a');a.context.window.CoBridesCloud.status=()=>({pending:true,state:'saving'});
 assert.match(vm.runInContext('profileSaveStatus()',a.context),/Saving/);
 a.context.window.CoBridesCloud.status=()=>({pending:true,state:'error'});
 assert.match(vm.runInContext('profileSaveStatus()',a.context),/waiting to save/);
});
