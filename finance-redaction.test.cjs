const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
for(const [file,api,key,data,marker] of [
 ['financial-reports.js','CoBridesFinancialReports','data-report-refresh',{project:'wedding',title:'Synthetic financial report',generated_at:'2026-01-01',totals:[{currency:'NGN',expenses:1,commitment:12345,net_paid:100,outstanding:12245,refunded:0}],vendors:[],expenses:[],payments:[]},'12,345'],
 ['shared-ledger.js','CoBridesSharedLedger','data-ledger-refresh',{expenses:[],editable:true},'data-ledger-reports'],
 ['support-allocations.js','CoBridesSupportAllocations','data-sa-refresh',{contributions:[],expenses:[],allocations:[],editable:true},'data-sa-new']
])test('BF-076 '+file+' clears cached financial UI after revoked access',async()=>{
 const events={},alert={textContent:''},dialog={open:true,innerHTML:'',setAttribute(){},addEventListener:(name,fn)=>events[name]=fn,showModal(){this.open=true;},querySelector:()=>alert,remove(){},close(){this.open=false;}};let denied=false;
 const user={id:'owner'},context=vm.createContext({window:{},document:{createElement:()=>dialog,body:{append(){}}},CoBridesAuth:{current:async()=>({user}),read:()=>({user}),request:async()=>{if(denied)throw Object.assign(Error('Financial access required'),{status:403,code:'42501'});return data;}}});
 vm.runInContext(fs.readFileSync(file,'utf8'),context);await context.window[api].open({project:'wedding',user,current:()=>true});assert(dialog.innerHTML.includes(marker));denied=true;await events.click({target:{closest:()=>({dataset:{},hasAttribute:n=>n===key,disabled:false})}});assert(!dialog.innerHTML.includes(marker));assert(!dialog.innerHTML.includes('ledger-summary'));assert(dialog.innerHTML.includes('Financial access required'));
});
