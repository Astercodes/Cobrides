const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
test('direct chat entry refreshes the existing legacy page after shared component registration',()=>{
 for(const hash of ['#communication','#people']){
  let renders=0;
  const c=vm.createContext({window:{},location:{hash},communicationPage:()=> 'Legacy notes',activeProject:()=>({sample:false,id:'local'}),collabChannels:()=>[],heading:()=>'',projectBar:()=>'',crypto:{randomUUID:()=> 'fixture'},setTimeout(){},document:{addEventListener(){},getElementById:()=>null},render(){renders++;assert(c.communicationPage().includes('shared-chat-fixture'));}});
  vm.runInContext(fs.readFileSync('shared-chat.js','utf8'),c);
  assert.equal(renders,hash==='#communication'?1:0);
 }
});
