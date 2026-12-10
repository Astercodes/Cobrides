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

test('project cards preserve original amounts despite platform conversion and escape malicious titles',()=>{const state={projects:[{id:'a',title:'<img src=x onerror="alert(1)">',location:'<script>alert(2)</script>',budget:2000,finance:{baseCurrency:'USD'}}],events:[],tasks:[],activeProjectId:'a'},c={state,heading:()=>'',planningButton:()=>'',formatDate:String,fm:()=>{throw Error('Converted price must not replace native budget');},FC:{originalFormat:(n,currency)=>currency+' '+n}};vm.createContext(c);const esc=fs.readFileSync('app.js','utf8').split('\n').find(l=>l.startsWith('const escapeHTML='));vm.runInContext(esc,c);vm.runInContext(fs.readFileSync('journey-studio.js','utf8').split('function journeyCelebrationCard')[0],c);const html=c.journeyProjectsPage();assert(html.includes('USD 2000'));assert(!html.includes('<img src=x'));assert(!html.includes('<script>'));assert(html.includes('&lt;img'));});
