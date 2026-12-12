/* Invitation presentation. Existing server permissions remain authoritative. */

const tiRoleTitle=role=>({'bridal-party':'Bridal party',bride:'Bride',planner:'Planner',partner:'Partner',family:'Family',sibling:'Sibling',friend:'Friend',vendor:'Vendor',guest:'Guest'}[role]||role);

function wpInviteComposer(role){const roles=role==='owner'?['partner','family','sibling','friend','bridal-party','planner','bride','vendor','guest']:['partner','family','sibling','friend','bridal-party','vendor','guest'];return `<div class="ti-create-action"><button class="button primary" type="button" data-ti-open>Create invitation</button></div><dialog id="ti-invite-dialog" aria-labelledby="ti-dialog-title"><div class="ti-dialog-heading"><h2 id="ti-dialog-title">Create invitation</h2><button class="button" type="button" data-ti-close>Close</button></div><div class="ti-composer"><div class="ti-intro"><span class="eyebrow">A PLACE IN YOUR CELEBRATION</span><h3>Bring your people <br>into the picture.</h3><p>A thoughtful invitation. The right access. A little more together.</p><div class="ti-seal" aria-hidden="true"><span>C</span><i></i></div><span class="ti-caption">YOUR DAY, WITH YOUR PEOPLE.</span></div><form id="wp-invite-form"><span class="eyebrow">INVITE TO YOUR WEDDING</span><h3>Who’s joining you?</h3><label class="field">Email address<input type="email" name="email" placeholder="someone@example.com" autocomplete="email" required maxlength="254"></label>${selectField('role','Their role',roles.map(id=>({id,title:tiRoleTitle(id)})),'partner')}<p class="ti-access-note">Access follows their role. Financial access is managed separately by the wedding owner.</p>${role==='owner'&&CoBridesIdentity.profile.account_type==='planner'?'<label class="check-option"><input type="checkbox" name="transfer">Transfer wedding ownership to the bride when she accepts</label>':''}<p data-ti-feedback role="alert"></p><div class="ti-composer-footer"><button class="button primary" type="submit">Create invitation</button><small>Choose how to share it next.</small></div></form></div></dialog>`;}

function tiStatus(invite){return invite.accepted_at?'Accepted':invite.revoked?'Revoked':new Date(invite.expires_at)<=new Date()?'Expired':'Pending';}

function tiShareLinks(invite,title){const link=location.origin+'/collaborate.html#invite='+invite.token,message='Join '+title+' on Cobridey. Sign in with '+invite.email+': '+link;return `<button class="button primary" type="button" data-ti-email="${escapeHTML(invite.id)}">Send email</button><span role="status" data-ti-email-status="${escapeHTML(invite.id)}"></span><a class="button" href="mailto:${encodeURIComponent(invite.email)}?subject=${encodeURIComponent('Your Cobridey wedding invitation')}&body=${encodeURIComponent(message)}">Open mail app</a><a class="button" href="https://wa.me/?text=${encodeURIComponent(message)}" target="_blank" rel="noopener noreferrer">WhatsApp</a><a class="button" href="sms:?body=${encodeURIComponent(message)}">Message</a><button class="button" type="button" data-wp-copy="${escapeHTML(link)}">Copy link</button>`;}

function wpInvitationReady(invite,title){return `<section class="ti-ready"><div><span class="eyebrow">READY TO SHARE</span><h3>A place for ${escapeHTML(invite.email)}.</h3><p>${escapeHTML(tiRoleTitle(invite.role))} access · Sign in with the invited email to join.</p></div><div class="ti-share-actions">${tiShareLinks(invite,title)}</div></section>`;}

function wpInvitationList(invites,title){setTimeout(tiLoadEmailStatuses,0);const pending=invites.filter(i=>tiStatus(i)==='Pending').length;return `<section class="ti-invitations"><div class="ti-section-heading"><div><span class="eyebrow">THE NEXT HELLO</span><h3>Your invitations <span>${invites.length}</span></h3></div><span class="ti-pending-count">${pending} awaiting a reply</span></div><div class="ti-invite-grid">${invites.map(i=>{const status=tiStatus(i),date=new Date(i.expires_at),valid=!Number.isNaN(date.getTime());return `<article class="ti-invite-card"><div class="ti-card-top"><span class="ti-letter" aria-hidden="true">${escapeHTML(i.email.slice(0,1).toUpperCase())}</span><span class="ti-status ti-${status.toLowerCase()}"><i></i>${status}</span></div><h4>${escapeHTML(i.email)}</h4><span class="ti-role">${escapeHTML(tiRoleTitle(i.role))}</span><p>${status==='Pending'?'Invitation expires '+(valid?date.toLocaleDateString(undefined,{month:'short',day:'numeric'}):'in seven days'):status==='Accepted'?'Invitation accepted. Current team access is shown above.':status==='Expired'?'Create a new invitation to welcome them.':'This invitation is no longer active.'}</p>${status==='Pending'?`<details class="ti-card-share"><summary>Share invitation</summary><div class="ti-share-actions">${tiShareLinks(i,title)}</div></details><button class="text-link ti-revoke" type="button" data-wp-revoke="${i.id}">Revoke invitation</button>`:''}</article>`;}).join('')||'<div class="ti-empty"><span class="ti-empty-mark" aria-hidden="true">C</span><h4>Your circle starts here.</h4><p>Invite your partner, siblings, friends, family or planning team. Their invitation will appear here.</p></div>'}</div></section>`;}



function tiOpenInvitation(){const dialog=document.querySelector('#ti-invite-dialog');if(!dialog)return;if(!dialog.open)dialog.showModal();dialog.querySelector('input[name="email"]')?.focus();}

document.addEventListener('click',event=>{const button=event.target.closest('[data-ti-open],[data-ti-close]');if(!button)return;if(button.hasAttribute('data-ti-open'))tiOpenInvitation();else document.querySelector('#ti-invite-dialog')?.close();});



function tiEmailMessage(result){if(result.delivery==='email.delivered')return 'Delivered';if(['email.bounced','email.complained','email.suppressed','email.failed'].includes(result.delivery))return 'Email could not be delivered. You can share the link.';if(result.delivery==='email.delivery_delayed')return 'Delivery delayed';return {queued:'Email queued',inflight:'Sending email…',accepted:'Sent · awaiting delivery confirmation',failed:'Email could not be sent. You can share the link.',cancelled:'Email cancelled',uncertain:'Delivery unconfirmed. You can share the link.'}[result.state]||'';}

function tiShowEmailStatus(id,result){document.querySelectorAll('[data-ti-email-status]').forEach(node=>{if(node.dataset.tiEmailStatus===id)node.textContent=tiEmailMessage(result);});document.querySelectorAll('[data-ti-email]').forEach(button=>{if(button.dataset.tiEmail===id){button.disabled=result.state!=='not_sent';button.textContent=result.state==='not_sent'?'Send email':'Email requested';}});}

async function tiLoadEmailStatuses(){const ids=[...new Set([...document.querySelectorAll('[data-ti-email]')].map(b=>b.dataset.tiEmail))];await Promise.all(ids.map(async id=>{try{const result=await wpRequest('/rest/v1/rpc/cb_invitation_email_status',{p_invite:id});tiShowEmailStatus(id,result);}catch{}}));}

document.addEventListener('click',async event=>{const button=event.target.closest('[data-ti-email]');if(!button)return;button.disabled=true;const id=button.dataset.tiEmail;try{const result=await wpRequest('/rest/v1/rpc/cb_send_invitation_email',{p_invite:id});tiShowEmailStatus(id,result);let checks=0;const timer=setInterval(async()=>{if(++checks>24||!button.isConnected){clearInterval(timer);return;}try{const status=await wpRequest('/rest/v1/rpc/cb_invitation_email_status',{p_invite:id});tiShowEmailStatus(id,status);if((status.delivery&&status.delivery!=='email.delivery_delayed')||['failed','cancelled','uncertain'].includes(status.state))clearInterval(timer);}catch{clearInterval(timer);}},10000);}catch(error){try{const current=await wpRequest('/rest/v1/rpc/cb_invitation_email_status',{p_invite:id});if(current.state&&current.state!=='not_sent'){tiShowEmailStatus(id,current);return;}}catch{}tiShowEmailFailure(id,error);}});


async function tiCreateInvitation(form,remote,data,transfer){
 const email=String(data.get('email')||'').trim().toLowerCase(),role=data.get('role');
 if(!email||email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw Error('Enter a valid email address.');
 const signature=JSON.stringify([remote.id,email,role,transfer]);
 if(form.dataset.tiSignature!==signature){form.dataset.tiRequest=crypto.randomUUID();form.dataset.tiSignature=signature;}
 const payload={id:form.dataset.tiRequest,project_id:remote.id,email,role,created_by:CoBridesIdentity.user.id,transfer_ownership:transfer};
 try{return wpValue(await wpRequest('/rest/v1/cb_invites',payload));}
 catch(error){const rows=await wpRequest('/rest/v1/cb_invites?select=*&id=eq.'+encodeURIComponent(payload.id));const old=rows[0];if(old&&old.project_id===payload.project_id&&old.email===email&&old.role===role&&old.transfer_ownership===transfer&&tiStatus(old)==='Pending')return old;throw error;}
}

async function tiCopyInvitation(link){
 try{await navigator.clipboard.writeText(link);toast('Invitation link copied.');return true;}
 catch{const status=document.querySelector('#wp-status');if(status){status.innerHTML='<label class="field">Copy this invitation link<input readonly aria-label="Invitation link" value="'+escapeHTML(link)+'"></label><p>Select the link and copy it using your browser.</p>';status.querySelector('input')?.focus();status.querySelector('input')?.select();}else toast('Open Share invitation to copy the link.');return false;}
}

function tiShowEmailFailure(id,error){
 const message='Email request could not be confirmed. '+String(error?.message||'Try again or copy the invitation link.');
 document.querySelectorAll('[data-ti-email-status]').forEach(node=>{if(node.dataset.tiEmailStatus===id)node.textContent=message;});
 document.querySelectorAll('[data-ti-email]').forEach(button=>{if(button.dataset.tiEmail===id){button.disabled=false;button.textContent='Retry email';}});
}
