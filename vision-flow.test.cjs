const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),VisionCore=require('./vision-core');
const source=fs.readFileSync('vision-studio.js','utf8');
function capture({resolved='https://www.instagram.com/p/Example/'}={}){const project={id:'p'},s={projects:[project],events:[],contacts:[],visions:[],visionBoards:[{id:'a',projectId:'p',title:'Wedding'},{id:'b',projectId:'p',title:'Fashion'}]};let calls=0,n=0;const c=vm.createContext({URL,VisionCore,FormData:class{constructor(form){this.form=form}getAll(){return this.form.ids}},visionCaptureBusy:false,visionCaptureMessage:'',visionBoardId:'a',visionTab:'My Boards',visionEditor:'add-link',visionQuery:'',visionStatus:'All',visionSelected:new Set(),activeProject:()=>project,vsRows:key=>s[key],vsCommit:fn=>fn(s),financeCurrency:()=> 'NGN',uid:()=>String(++n),render(){},fetch:async()=>{calls++;return {ok:true,status:200,headers:{get:()=> 'application/json'},json:async()=>({title:'Bridal reel',image:'https://i.pinimg.com/preview.jpg',description:'Wedding idea',url:resolved})};}});c.CoBridesImports={fetch:c.fetch};vm.runInContext(source.slice(source.indexOf('async function vsCapture('),source.indexOf('function vsCollectionOverview(')),c);vm.runInContext(source.slice(source.indexOf('function vsSelectedBoards('),source.indexOf("\nwindow.addEventListener('cb-inspiration")),c);const form={ids:[],querySelector:()=>({disabled:false,textContent:''}),reset(){}};return {c,s,run:(data)=>{form.ids=data.boardIds||[data.boardId];return c.vsCapture(form,data,'p')},calls:()=>calls};}
test('single-link capture saves into the selected collection and opens that collection',async()=>{const h=capture();await h.run({boardId:'b',url:'https://www.instagram.com/p/Example/'});assert.equal(h.s.visions.length,1);assert.equal(h.s.visions[0].boardIds[0],'b');assert.equal(h.s.visions[0].previewImage,'https://i.pinimg.com/preview.jpg');assert.equal(h.c.visionBoardId,'b');assert.equal(h.c.visionEditor,'');assert.equal(h.c.visionTab,'My Boards');});
test('saving a link again preserves its notes and adds its existing record to the new collection',async()=>{const h=capture();await h.run({boardId:'a',url:'https://www.instagram.com/p/Example/'});h.s.visions[0].note='My own note';await h.run({boardId:'b',url:'https://www.instagram.com/p/Example/'});assert.equal(h.s.visions.length,1);assert.equal(h.s.visions[0].note,'My own note');assert.deepEqual([...h.s.visions[0].boardIds],['a','b']);});
test('saved-folder URLs do not create empty inspirations or trigger collection imports',async()=>{const h=capture();await assert.rejects(h.run({boardId:'a',url:'https://www.instagram.com/me/saved/wedding/123/'}),/individual Instagram post or reel/);assert.equal(h.calls(),0);assert.equal(h.s.visions.length,0);});
test('multi-board selection deduplicates and rejects unavailable or cross-project boards',()=>{const c=vm.createContext({FormData:class{constructor(f){this.f=f}getAll(){return this.f.ids}},vsRows:()=>[{id:'a'},{id:'b'},{id:'all',aggregate:true},{id:'old',archived:true}]});vm.runInContext(source.slice(source.indexOf('function vsSelectedBoards('),source.indexOf("\nwindow.addEventListener('cb-inspiration")),c);assert.deepEqual(Array.from(c.vsSelectedBoards({ids:['a','b','a']})),['a','b']);for(const ids of [[],['other-project'],['all'],['old']])assert.throws(()=>c.vsSelectedBoards({ids}));});
test('palette controls and dialog contents never open the object viewer',()=>{const refined=fs.readFileSync('vision-refined.js','latin1'),start=refined.indexOf('function vrOpen('),end=refined.indexOf("document.addEventListener('click'",start);let queries=0;const c=vm.createContext({document:{querySelector(){queries++;throw Error('Should not open')}}});vm.runInContext(refined.slice(start,end),c);c.vrOpen({closest:()=>({})});assert.equal(queries,0);});

test('single-link capture supports multiple chosen boards without duplicating the idea',async()=>{const h=capture();await h.run({boardIds:['a','b'],url:'https://www.instagram.com/p/Example/'});assert.equal(h.s.visions.length,1);assert.deepEqual(Array.from(h.s.visions[0].boardIds),['a','b']);});

test('deleting an inspiration exits its detail view, removes it from all boards, and cannot toggle it back',()=>{const state={visions:[{id:'idea',projectId:'p',boardIds:['a','b']},{id:'other',projectId:'q',boardIds:['q-board']}]},selected=new Set(['idea']);const c=vm.createContext({state,visionSelected:selected,visionEditor:'detail:idea',visionTab:'My Boards',visionCaptureMessage:'',activeProject:()=>({id:'p'}),vsCommit:fn=>fn(state),document:{querySelector:()=>null}});vm.runInContext(source.slice(source.indexOf('function vsDeleteInspiration('),source.indexOf("\nwindow.addEventListener('cb-inspiration")),c);c.vsDeleteInspiration('idea');assert.equal(state.visions[0].archived,true);assert.equal(c.visionEditor,'');assert.equal(selected.has('idea'),false);for(const board of [{id:'a'},{id:'b'},{id:'all',aggregate:true}])assert.equal(VisionCore.collectionItems(state,'p',board).length,0);c.vsDeleteInspiration('idea');assert.equal(state.visions[0].archived,true);assert.throws(()=>c.vsDeleteInspiration('other'));assert.equal(state.visions[1].archived,undefined);});


test('equivalent Instagram creator-prefixed and canonical reel links reuse one idea and retain its notes',async()=>{
 const h=capture({resolved:'https://www.instagram.com/reel/DdKzgTJoO_P/'});
 await h.run({boardId:'a',url:'https://www.instagram.com/designer/reel/DdKzgTJoO_P/?igsh=test'});h.s.visions[0].note='My own styling note';
 await h.run({boardId:'b',url:'https://www.instagram.com/reel/DdKzgTJoO_P/'});
 assert.equal(h.s.visions.length,1);assert.equal(h.s.visions[0].note,'My own styling note');assert.deepEqual(Array.from(h.s.visions[0].boardIds),['a','b']);assert(h.s.visions[0].sourceUrl.includes('/designer/reel/'));
});
test('Pinterest short and resolved Pin URLs reuse the same record',async()=>{
 const h=capture({resolved:'https://www.pinterest.com/pin/123456789/'});
 await h.run({boardId:'a',url:'https://pin.it/qaShort'});await h.run({boardId:'b',url:'https://www.pinterest.com/pin/123456789/'});
 assert.equal(h.s.visions.length,1);assert.deepEqual(Array.from(h.s.visions[0].boardIds),['a','b']);assert.equal(h.s.visions[0].sourceUrl,'https://pin.it/qaShort');
});
test('canonical source identity keeps different posts and query-dependent websites distinct',()=>{
 assert.equal(VisionCore.sourceKey('https://www.instagram.com/p/ABC123/?igsh=x'),VisionCore.sourceKey('https://www.instagram.com/creator/reel/ABC123/'));
 assert.notEqual(VisionCore.sourceKey('https://www.instagram.com/p/ABC123/'),VisionCore.sourceKey('https://www.instagram.com/p/DEF456/'));
 assert.notEqual(VisionCore.sourceKey('https://example.com/product?id=1'),VisionCore.sourceKey('https://example.com/product?id=2'));
});


test('canceling inspiration deletion does not mutate the item or its board memberships',()=>{
 const idea={id:'idea',projectId:'p',boardIds:['a','b']};let deleted=0;const c=vm.createContext({vsRows:()=>[idea],confirm:()=>false,vsDeleteInspiration:()=>deleted++});
 vm.runInContext(source.slice(source.indexOf('function vsRequestDelete('),source.indexOf("\nwindow.addEventListener('cb-inspiration")),c);
 assert.equal(c.vsRequestDelete('idea'),false);assert.equal(deleted,0);assert.deepEqual(idea.boardIds,['a','b']);assert.equal(idea.archived,undefined);
 c.confirm=()=>true;assert.equal(c.vsRequestDelete('idea'),true);assert.equal(deleted,1);assert.throws(()=>c.vsRequestDelete('foreign'));
});
