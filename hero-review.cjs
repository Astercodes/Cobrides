const {chromium}=require('C:/Users/ayeni/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('https://hero.test/**',async r=>{const u=new URL(r.request().url()),f=path.join(process.cwd(),u.pathname==='/'?'index.html':u.pathname);if(!fs.existsSync(f))return r.fulfill({status:404,body:''});const range=r.request().headers()['range'];if(range&&f.endsWith('.mp4')){const bytes=fs.readFileSync(f),match=/bytes=(\d+)-(\d*)/.exec(range),start=Number(match?.[1]||0),end=Math.min(Number(match?.[2]||bytes.length-1),bytes.length-1);return r.fulfill({status:206,headers:{'Content-Type':'video/mp4','Accept-Ranges':'bytes','Content-Range':"bytes "+start+'-'+end+'/'+bytes.length},body:bytes.subarray(start,end+1)});}const type={'.html':'text/html','.css':'text/css','.js':'text/javascript','.mp4':'video/mp4','.jpg':'image/jpeg','.webp':'image/webp','.ttf':'font/ttf','.svg':'image/svg+xml'}[path.extname(f)]||'application/octet-stream';return r.fulfill({contentType:type,body:fs.readFileSync(f)});});
  const scenes=['proposal','traditional','wedding','honeymoon'];let total=0;
  await page.goto('https://hero.test/');
  for(const scene of scenes){
   await page.waitForFunction(name=>{const v=document.querySelector('video');return document.querySelector('.hero-background-film').dataset.scene===name&&v.readyState>=2&&v.currentTime>.1;},scene);
   const info=await page.locator('video').evaluate(v=>({duration:v.duration,muted:v.muted,inline:v.playsInline,controls:v.controls}));assert(info.muted&&info.inline&&!info.controls);total+=info.duration;
   await page.evaluate(async()=>{const v=document.querySelector('video');v.pause();v.currentTime=3;await new Promise(r=>v.addEventListener('seeked',r,{once:true}));});
   for(const width of [1440,390,375]){await page.setViewportSize({width,height:width>400?900:844});await page.waitForFunction(()=>document.documentElement.scrollWidth<=innerWidth+1,null,{timeout:2000});if(width!==375)await page.screenshot({path:`C:/Users/ayeni/Downloads/cobridey-${scene}-${width}.png`});}
   await page.locator('video').dispatchEvent('ended');
  }
  assert(total>=45&&total<=50,`Expected roughly 48 seconds, got ${total}`);
  await page.waitForFunction(()=>document.querySelector('.hero-background-film').dataset.scene==='proposal'&&document.querySelector('video').currentTime>.1);
  await page.route(/\/hero-motion\/(?:mobile\/)?traditional\.mp4$/,r=>r.abort());await page.locator('video').dispatchEvent('ended');
  await page.waitForFunction(()=>document.querySelector('.hero-background-film').dataset.scene==='wedding'&&document.querySelector('video').readyState>=2);
  await page.emulateMedia({reducedMotion:'reduce'});await page.reload();assert.equal(await page.locator('video').getAttribute('src'),null);
  await page.emulateMedia({reducedMotion:'no-preference'});await page.addInitScript(()=>Object.defineProperty(navigator,'connection',{value:{saveData:true,addEventListener(){}}}));await page.reload();assert.equal(await page.locator('video').getAttribute('src'),null);
  assert.deepEqual(errors,[]);console.log(`Hero passed: four scenes (${total.toFixed(1)}s), sequence wraps, failed scene skips, mobile fit, silent inline playback, reduced-motion and data-saving avoid video downloads.`);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
