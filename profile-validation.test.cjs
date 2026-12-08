const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('app.js','utf8');
const start=source.indexOf("if(e.target.id==='profile-form'){");
const end=source.indexOf("if(e.target.id==='editor-form')",start);
const submit=new vm.Script('(function(){'+source.slice(start,end)+'})()');
function attempt(value){
  const state={profile:{name:'Wisdom Levy',guestCount:100}};
  const errors=[];let saves=0;
  submit.runInNewContext({e:{target:{id:'profile-form'}},data:{name:'Wisdom Levy',budget:'0',guestCount:value},state,toast:m=>errors.push(m),save:()=>saves++,render:()=>{}});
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
