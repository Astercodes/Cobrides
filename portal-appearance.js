/* Device appearance preference. No wedding data or account access is changed. */
(()=>{'use strict';
const root=document.documentElement,key='cobridey.appearance',paper='[data-cb-paper],.dl-editor,.dl-document,.dl-paper,.dl-paper-mini,.gs-paper-thumb,.sn-collection-paper,#invitation-preview,.sn-proof,.stationery-preview,.wedding-preview,.wedding-site-preview,[contenteditable="true"],.vs-collection-cover,.vr-color-story,.vr-color-chip,.vr-palette,.color-swatch,[data-color],[data-hex]',art='.vs-collection-cover,.vr-color-story,.vr-color-chip,.vr-palette,.color-swatch,[data-color],[data-hex]',brand='#mobile-navigation,.sidebar,[data-participant] aside',skip=paper+','+brand+',svg,canvas,video,img,iframe';
let theme='light',timer=0,observer;
try{theme=localStorage.getItem(key)==='dark'?'dark':'light';}catch{}
root.dataset.cbTheme=theme;
function rgb(value){const modern=String(value).match(/^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\)/);if(modern)return {r:Number(modern[1])*255,g:Number(modern[2])*255,b:Number(modern[3])*255,a:Number(modern[4]??1)};const m=String(value).match(/^rgba?\(([^)]+)\)/);if(!m)return null;const n=m[1].split(/[,\s/]+/).filter(Boolean).map(Number);return n.length>=3?{r:n[0],g:n[1],b:n[2],a:n[3]??1}:null;}
function luminance(c){const f=v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;};return .2126*f(c.r)+.7152*f(c.g)+.0722*f(c.b);}
function gradientColors(value){return [...String(value).matchAll(/rgba?\([^)]+\)/g)].map(m=>rgb(m[0])).filter(c=>c&&c.a>.65);}
function protectedElement(el){return el.matches(skip)||Boolean(el.closest(skip));}
function updateButtons(){document.querySelectorAll('[data-cb-appearance-toggle]').forEach(b=>{const dark=theme==='dark';b.setAttribute('aria-pressed',String(dark));b.setAttribute('aria-label',dark?'Switch to light appearance':'Switch to dark appearance');b.title=dark?'Switch to light appearance':'Switch to dark appearance';b.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8">'+(dark?'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5"/>':'<path d="M20.5 13.1A8.5 8.5 0 0 1 10.9 3.5a8.5 8.5 0 1 0 9.6 9.6Z"/>')+'</svg><span class="cb-appearance-label">'+(dark?'Light':'Dark')+'</span>';});}
function mount(){if(document.querySelector('[data-cb-appearance-toggle]'))return;const header=document.querySelector('body.workspace-app main>header,body>header');if(!header)return;const b=document.createElement('button');b.type='button';b.className='cb-appearance-toggle';b.dataset.cbAppearanceToggle='';header.insertBefore(b,header.querySelector('.profile-button'));b.addEventListener('click',()=>setTheme(theme==='dark'?'light':'dark'));updateButtons();}
function adapt(){timer=0;if(!document.body)return;observer?.disconnect();root.dataset.cbChanging='';mount();
 if(theme!=='dark'){document.querySelectorAll('[data-cb-surface],[data-cb-ink]').forEach(el=>{el.removeAttribute('data-cb-surface');el.removeAttribute('data-cb-ink');});delete root.dataset.cbChanging;observe();return;}
 // Read before writing so newly rendered legacy cards can share the dark theme
 // without changing product photos, palette colors or printable document artwork.
 const all=[...document.body.querySelectorAll('*')],elements=all.filter(el=>!protectedElement(el)&&!['SCRIPT','STYLE','LINK','OPTION','PATH','META'].includes(el.tagName)),inkElements=all.filter(el=>(!protectedElement(el)||Boolean(el.closest(art)))&&!['SCRIPT','STYLE','LINK','OPTION','PATH','META','SVG'].includes(el.tagName)&&!el.closest('svg'));
 const surfaces=[];for(const el of elements){if(el.hasAttribute('data-cb-surface'))continue;const s=getComputedStyle(el),c=rgb(s.backgroundColor),g=gradientColors(s.backgroundImage);if(s.backgroundImage.includes('url('))continue;if(c&&c.a>.65&&luminance(c)>.35||g.length&&g.every(c=>luminance(c)>.32))surfaces.push(el);}
 surfaces.forEach(el=>el.setAttribute('data-cb-surface',''));
 const styles=new Map(),backgrounds=new Map(),style=el=>{if(!styles.has(el))styles.set(el,getComputedStyle(el));return styles.get(el);};
 function background(el){if(!el||el===root)return [{r:17,g:16,b:22,a:1}];if(backgrounds.has(el))return backgrounds.get(el);const s=style(el),g=gradientColors(s.backgroundImage),c=rgb(s.backgroundColor);let result=g.length?g:c&&c.a>.85?[c]:background(el.parentElement);backgrounds.set(el,result);return result;}
 const inks=[];for(const el of inkElements){const colors=background(el),light=.95,dark=.007;const contrast=ink=>Math.min(...colors.map(c=>{const l=luminance(c);return (Math.max(ink,l)+.05)/(Math.min(ink,l)+.05);}));inks.push([el,contrast(light)>=contrast(dark)?'light':'dark']);}
 inks.forEach(([el,ink])=>{if(el.dataset.cbInk!==ink)el.dataset.cbInk=ink;});delete root.dataset.cbChanging;observe();
}
function schedule(){if(!timer)timer=requestAnimationFrame(adapt);}
function observe(){observer?.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['class','style','open']});}
function setTheme(value){theme=value==='dark'?'dark':'light';root.dataset.cbChanging='';root.dataset.cbTheme=theme;try{localStorage.setItem(key,theme);}catch{}updateButtons();adapt();window.dispatchEvent(new CustomEvent('cobridey:appearance',{detail:{theme}}));}
function start(){mount();observer=new MutationObserver(records=>{if(records.some(r=>r.type==='attributes'||[...r.addedNodes,...r.removedNodes].some(n=>n.nodeType===1)))schedule();});adapt();window.addEventListener('storage',e=>{if(e.key===key)setTheme(e.newValue);});window.addEventListener('pageshow',schedule);window.addEventListener('resize',schedule,{passive:true});}
window.CobrideyAppearance={set:setTheme,get:()=>theme};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
