/* Immediate action feedback. Existing handlers remain responsible for completion and errors. */
(()=>{'use strict';
 const pending=new WeakMap(),activated=new WeakMap();
 function paint(button,explicit=false,label=''){
  const existing=pending.get(button);if(existing)return existing.end;
  const state={explicit,disabled:button.disabled,busy:button.getAttribute('aria-busy'),nodes:label?[...button.childNodes]:null};
  const end=()=>{if(pending.get(button)!==state)return;pending.delete(button);button.classList.remove('cb-action-pending');if(state.busy===null)button.removeAttribute('aria-busy');else button.setAttribute('aria-busy',state.busy);if(state.nodes)button.replaceChildren(...state.nodes);if(explicit)button.disabled=state.disabled;};
  state.end=end;pending.set(button,state);button.classList.add('cb-action-pending');button.setAttribute('aria-busy','true');if(label)button.textContent=label;if(explicit)button.disabled=true;return end;
 }
 function begin(button,{label=''}={}){return button?paint(button,true,label):()=>{};}
 function activate(button){if(button&&!button.disabled)activated.set(button,Date.now()+1500);}
 document.addEventListener('click',event=>activate(event.target.closest?.('button')),true);
 document.addEventListener('submit',event=>activate(event.submitter||event.target.querySelector('button[type="submit"],button:not([type])')),true);
 new MutationObserver(records=>{for(const record of records){const button=record.target;if(button.tagName!=='BUTTON')continue;const state=pending.get(button);if(state?.explicit)continue;if(button.disabled){if(!state&&(activated.get(button)||0)>=Date.now())paint(button);}else if(state)state.end();}}).observe(document.documentElement,{subtree:true,attributes:true,attributeFilter:['disabled']});
 window.CobrideyFeedback={begin};
})();
