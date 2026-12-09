const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('app.js','utf8');
const start=source.indexOf("if(e.target.id==='profile-form'){");
const end=source.indexOf("if(e.target.id==='editor-form')",start);
const submit=new vm.Script('(function(){'+source.slice(start,end)+'})()');
function attempt(value,extra={}){
  const state={profile:{name:'Wisdom Levy',guestCount:100}};
  const errors=[];let saves=0;
  submit.runInNewContext({e:{target:{id:'profile-form'}},data:{name:'Wisdom Levy',budget:'0',guestCount:value,...extra},state,CobrideyProfileCore:require('./profile-core'),activeProject:()=>({date:'2028-02-29',budget:500000,finance:{baseCurrency:'NGN'}}),clearProfileDraft:()=>{},toast:m=>errors.push(m),save:()=>saves++,render:()=>{}});
  return {state,errors,saves};
}
test('profile refuses fractional, negative, nonfinite and excessive guest counts without saving',()=>{
  for(const value of ['1.5','-1','100001','Infinity','NaN','abc']){
    const result=attempt(value);
    assert.equal(result.saves,0,value);
    assert.equal(result.state.profile.guestCount,100,value);
    assert.equal(result.errors.length,1,value);
  }
});
test('profile accepts empty, zero and boundary whole guest counts',()=>{
  for(const value of ['', '0','180','100000']){
    const result=attempt(value);
    assert.equal(result.saves,1,value);
    assert.equal(result.state.profile.guestCount,Number(value));
  }
});
test('prototype reset control and its destructive handler are absent',()=>{
  assert.doesNotMatch(source,/id="reset"|b\.id==='reset'|Reset prototype data/);
});

test('profile blocks partner and location values beyond onboarding limits',()=>{
 for(const extra of [{partner:'P'.repeat(101)},{location:'L'.repeat(181)}])assert.equal(attempt('80',extra).saves,0);
 assert.equal(attempt('80',{partner:'P'.repeat(100),location:'L'.repeat(180)}).saves,1);
});

test('profile ignores forged date and budget and mirrors authoritative project values',()=>{
 const result=attempt('80',{date:'1990-01-01',budget:'Infinity',currency:'USD'});
 assert.equal(result.saves,1);
 assert.equal(result.state.profile.date,'2028-02-29');
 assert.equal(result.state.profile.budget,500000);
 assert.equal(result.state.profile.budgetCurrency,'NGN');
});

test('project projection preserves zero and blank dates rather than falling back to stale profile values',()=>{
 const core=require('./profile-core');
 for(const currency of ['NGN','USD','GBP']){
  const profile={date:'2027-05-22',budget:15000000};
  assert.deepEqual(core.wedding(profile,{title:'Our wedding',date:'',budget:0,finance:{baseCurrency:currency}}),{title:'Our wedding',date:'',budget:0,currency});
  assert.equal(profile.budget,15000000);
 }
});
