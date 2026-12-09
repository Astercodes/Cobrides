const test=require('node:test'),assert=require('node:assert/strict'),C=require('./onboarding-core'),fs=require('node:fs'),vm=require('node:vm');
const identity={user:{id:'qa-bride'},profile:{full_name:'QA Bride'}};
function input(extra={}){return {...C.defaults(null,identity),stage:'Engaged',title:'QA wedding',...extra};}
let sequence=0;const id=()=>`qa-${++sequence}`;
test('all bridal stages and supported currencies preserve their amount and currency without seeded wedding records',()=>{
 for(const stage of C.stages)for(const currency of C.currencies){const state=C.build(null,identity,input({stage,currency,budget:'123.45'}),id,'2026-12-08');assert.equal(state.profile.stage,stage);assert.equal(state.projects[0].budget,123.45);assert.equal(state.projects[0].finance.baseCurrency,currency);assert.equal(state.events.length,0);assert.equal(state.guests.length,0);}
});
test('setup rejects nonfinite, negative, nonnumeric and unsafe extreme budgets',()=>{
 for(const budget of [-1,'abc',Infinity,NaN,'1e309','1e99'])assert.throws(()=>C.build(null,identity,input({budget}),id,'2026-12-08'),String(budget));
});
test('guest estimate rejects invalid values and accepts supported whole boundaries',()=>{
 for(const guestCount of [-1,1.5,'abc',Infinity,100001])assert.throws(()=>C.build(null,identity,input({guestCount}),id,'2026-12-08'));
 for(const guestCount of ['',0,1,100000])assert.equal(C.build(null,identity,input({guestCount}),id,'2026-12-08').profile.guestCount,Number(guestCount));
});
test('calendar validation accepts leap day and rejects impossible dates',()=>{
 assert.equal(C.build(null,identity,input({dateStatus:'Confirmed',date:'2028-02-29'}),id,'2026-12-08').projects[0].date,'2028-02-29');
 for(const date of ['2027-02-29','2028-02-30','2028-13-01','not-a-date'])assert.throws(()=>C.build(null,identity,input({dateStatus:'Confirmed',date}),id,'2026-12-08'));
});
test('stored calendar dates and the production formatter remain stable across timezones',()=>{
 const source=fs.readFileSync('planning.js','utf8'),start=source.indexOf('const formatDate='),end=source.indexOf('const eventTitle=',start),formatter=source.slice(start,end);
 const prior=process.env.TZ;
 try{for(const zone of ['UTC','America/New_York','Pacific/Honolulu','Pacific/Auckland','Asia/Kolkata']){process.env.TZ=zone;const date=C.build(null,identity,input({dateStatus:'Confirmed',date:'2028-02-29'}),id,'2026-12-08').projects[0].date;const formatted=vm.runInNewContext(formatter+`;formatDate('${date}')`,{state:{platformSettings:{locale:'en-GB'}},Date});assert.equal(formatted,'29 Feb 2028',zone);}}
 finally{if(prior===undefined)delete process.env.TZ;else process.env.TZ=prior;}
});
