/* A quiet motion treatment, with a static equivalent for reduced motion. */
(()=>{
 const hero=document.querySelector('.hero'),art=hero?.querySelector('.hero-background-film');if(!art)return;
 const video=art.querySelector('video'),motion=matchMedia('(prefers-reduced-motion: reduce)'),mobile=matchMedia('(max-width:760px)'),connection=navigator.connection;
 const scenes=[{name:'proposal',focus:'78%'},{name:'traditional',focus:'78%'},{name:'wedding',focus:'78%'},{name:'honeymoon',focus:'76%'}];
 let visible=true,index=0;const failed=new Set();
 const allowed=()=>!motion.matches&&!connection?.saveData&&!document.hidden&&visible;
 const base=()=>`assets/editorial/hero-motion/${mobile.matches?'mobile/':''}`;
 const showPoster=()=>{const scene=scenes[index],poster=`${base()}${scene.name}.jpg`;video.poster=poster;art.style.backgroundImage=`url("${poster}")`;art.style.setProperty('--hero-focus',mobile.matches?'80%':scene.focus);art.dataset.scene=scene.name;art.dataset.variant=mobile.matches?'mobile':'desktop';};
 const update=()=>{if(!allowed()||failed.size===scenes.length){video.pause();if(motion.matches||connection?.saveData)art.dataset.playback='poster';return;}if(!video.getAttribute('src')){showPoster();art.dataset.playback='poster';video.src=`${base()}${scenes[index].name}.mp4`;}video.muted=true;video.play().then(()=>{if(!allowed())video.pause();else art.dataset.playback='playing';}).catch(()=>{art.dataset.playback='poster';});};
 const advance=()=>{if(failed.size===scenes.length){video.pause();return;}do{index=(index+1)%scenes.length;}while(failed.has(index));video.removeAttribute('src');showPoster();update();};
 video.loop=false;video.addEventListener('ended',advance);video.addEventListener('error',()=>{failed.add(index);advance();});
 motion.addEventListener('change',update);mobile.addEventListener('change',()=>{if(!video.getAttribute('src'))showPoster();});connection?.addEventListener?.('change',update);document.addEventListener('visibilitychange',update);window.addEventListener('pageshow',update);hero.addEventListener('pointerdown',()=>{if(art.dataset.playback==='poster')update();},{passive:true});
 if('IntersectionObserver' in window)new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;update();},{threshold:.05}).observe(hero);
 art.dataset.playback='poster';showPoster();update();
})();
(()=>{const target=document.querySelector('#hero-typed');if(!target)return;const lines=['Dream beautifully.','Plan confidently.','Celebrate fully.'],reduced=window.matchMedia?window.matchMedia('(prefers-reduced-motion: reduce)'):{matches:false};let line=0,index=lines[0].length,deleting=true,timer;function tick(){if(reduced.matches)return;const text=lines[line];if(deleting){index=Math.max(0,index-1);target.textContent=text.slice(0,index);if(index===0){line=(line+1)%lines.length;deleting=false;timer=setTimeout(tick,170);}else timer=setTimeout(tick,35);}else{index=Math.min(text.length,index+1);target.textContent=text.slice(0,index);if(index===text.length){deleting=true;timer=setTimeout(tick,1800);}else timer=setTimeout(tick,70);}}function start(){clearTimeout(timer);line=0;index=lines[0].length;deleting=true;target.textContent=lines[0];if(!reduced.matches)timer=setTimeout(tick,1800);}if(reduced.addEventListener)reduced.addEventListener('change',start);else if(reduced.addListener)reduced.addListener(start);document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')clearTimeout(timer);else start();});window.addEventListener('pageshow',start);start();})();

document.addEventListener('cobrides-region-change',()=>{const selected=document.querySelector('[data-preview][aria-selected="true"]');if(selected&&typeof selectPreview==='function')selectPreview(selected);});
