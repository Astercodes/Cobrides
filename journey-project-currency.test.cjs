const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
test('project budgets retain their own currencies when the active wedding changes',()=>{
  const projects=[{id:'ng',title:'Naira wedding',budget:1000000,finance:{baseCurrency:'NGN'}},{id:'us',title:'Dollar wedding',budget:2000,finance:{baseCurrency:'USD'}}];
  const state={projects,events:[],tasks:[],activeProjectId:'us'};
  const calls=[];
  const c={state,heading:()=>'',planningButton:()=>'',escapeHTML:String,formatDate:String,fm:(n,currency)=>{calls.push([n,currency]);return `${currency} ${n}`;},money:()=>{throw Error('Active-project formatter must not format other weddings');}};
  vm.createContext(c);vm.runInContext(fs.readFileSync('journey-studio.js','utf8').split('function journeyCelebrationCard')[0],c);
  for(const id of ['us','ng']){state.activeProjectId=id;calls.length=0;const html=c.journeyProjectsPage();assert.deepEqual(calls,[[1000000,'NGN'],[2000,'USD']]);assert.match(html,/NGN 1000000/);assert.match(html,/USD 2000/);}
  assert.equal(projects[0].budget,1000000);
});
