/* Immediate action feedback. Existing handlers remain responsible for completion and errors. */
(()=>{'use strict';
 const pending=new WeakMap(),activated=new WeakMap();let lastActivation;
 function paint(button,explicit=false,label=''){
  const existing=pending.get(button);if(existing)return existing.end;
  const state={explicit,disabled:button.disabled,busy:button.getAttribute('aria-busy'),nodes:label?[...button.childNodes]:null};
  const end=()=>{if(pending.get(button)!==state)return;pending.delete(button);button.classList.remove('cb-action-pending');if(state.busy===null)button.removeAttribute('aria-busy');else button.setAttribute('aria-busy',state.busy);if(state.nodes)button.replaceChildren(...state.nodes);if(explicit)button.disabled=state.disabled;};
  state.end=end;pending.set(button,state);button.classList.add('cb-action-pending');button.setAttribute('aria-busy','true');if(label)button.textContent=label;if(explicit)button.disabled=true;return end;
 }
 function begin(button,{label=''}={}){return button?paint(button,true,label):()=>{};}
 function activate(button){if(button&&!button.disabled){const expires=Date.now()+1500;activated.set(button,expires);lastActivation={button,expires};}}
 function network(){
  if(!lastActivation||lastActivation.expires<Date.now())return()=>{};
  const button=lastActivation.button;if(button.isConnected===false)return()=>{};let state=pending.get(button);if(state?.explicit)return()=>{};
  if(!state){paint(button);state=pending.get(button);}if(!state.requests)state.wasDisabled=button.disabled;
  state.requests=(state.requests||0)+1;button.disabled=true;let ended=false;
  return()=>{if(ended)return;ended=true;if(lastActivation?.button===button)lastActivation.expires=Date.now()+1500;if(--state.requests)return;if(!state.wasDisabled)button.disabled=false;if(!button.disabled)state.end();};
 }
 document.addEventListener('click',event=>activate(event.target.closest?.('button')),true);
 document.addEventListener('submit',event=>activate(event.submitter||event.target.querySelector('button[type="submit"],button:not([type])')),true);
 new MutationObserver(records=>{for(const record of records){const button=record.target;if(button.tagName!=='BUTTON')continue;const state=pending.get(button);if(state?.explicit||state?.requests)continue;if(button.disabled){if(!state&&(activated.get(button)||0)>=Date.now())paint(button);}else if(state)state.end();}}).observe(document.documentElement,{subtree:true,attributes:true,attributeFilter:['disabled']});
 window.CobrideyFeedback={begin,network};
})();
