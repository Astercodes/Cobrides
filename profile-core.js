(function(root){'use strict';
const keys=['name','partner','location','guestCount','style','traditions','priorities','celebrations'];
function validate(input){
 const value=Object.fromEntries(keys.map(key=>[key,String(input[key]??'').trim()]));
 if(!value.name)throw Error('Please add your first name.');
 if(value.name.length>120)throw Error('Keep your name within 120 characters.');
 if(value.partner.length>100)throw Error('Keep your partner’s name within 100 characters.');
 if(value.location.length>180)throw Error('Keep your location within 180 characters.');
 for(const key of ['style','traditions','priorities','celebrations'])if(value[key].length>500)throw Error('Keep each preparation note within 500 characters.');
 value.guestCount=Number(value.guestCount);
 if(!Number.isInteger(value.guestCount)||value.guestCount<0||value.guestCount>100000)throw Error('Use a whole number of guests between 0 and 100,000.');
 return value;
}
function wedding(profile,project){
 const source=project||profile;
 return {title:project?.title||'Your wedding',date:source.date||'',budget:Number.isFinite(Number(source.budget))?Number(source.budget):0,currency:project?.finance?.baseCurrency||source.budgetCurrency||source.currency||'NGN'};
}
const api={keys,validate,wedding};if(typeof module==='object'&&module.exports)module.exports=api;else root.CobrideyProfileCore=api;
})(typeof window==='object'?window:globalThis);
