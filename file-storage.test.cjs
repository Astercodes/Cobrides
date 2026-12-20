const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{webcrypto}=require('node:crypto');
test('executable filenames and executable bytes disguised as supported documents are rejected before upload',async()=>{
 const a=setup(),dos=new Uint8Array(64);dos[0]=0x4d;dos[1]=0x5a;
 await assert.rejects(a.files.upload(new Blob([dos],{type:'application/pdf'}),'cb-documents','Wedding plan.pdf'),/executable|supported/i);
 await assert.rejects(a.files.upload(new Blob(['harmless QA test'],{type:'text/plain'}),'cb-documents','Wedding notes.cmd'),/executable|supported/i);
 const named=new Blob(['harmless QA test'],{type:'text/plain'});Object.defineProperty(named,'name',{value:'hidden.cmd'});await assert.rejects(a.files.upload(named),/executable|supported/i);
 assert.equal(a.objects.size,0);
});
function setup(){const objects=new Map(),calls=[];let user='owner',failures=0,networkError=Error('Interrupted'),corrupt=false,credentials=0,onUpload=async()=>{};
 const node=()=>({style:{},setAttribute(){},textContent:'',hidden:false});
 const A={current:async()=>{credentials++;return user?{user:{id:user},access_token:'verified-token'}:null;},config:async()=>({url:'https://project.supabase.co',key:'publishable'}),request:async(path,body)=>{calls.push({path,body});if(body?.paths)return body.paths.map(p=>({path:p,signedURL:'/object/sign/'+path.split('/').pop()+'/'+p+'?token=temporary'}));return {signedURL:path.replace('/storage/v1/object/sign/','/object/sign/')+'?token=temporary'};}};
 const context=vm.createContext({window:{},CoBridesAuth:A,document:{body:{append(){}},createElement:node},Blob,URL,AbortSignal,crypto:webcrypto,fetch:async(url,options={})=>{if(url.startsWith('data:'))return fetch(url);calls.push({url,options});const key=url.split('/storage/v1/object/')[1]?.replace(/^authenticated\//,'');if(options.method==='POST'){if(failures-->0)throw networkError;if(objects.has(key))return new Response(JSON.stringify({statusCode:'409',message:'Already exists'}),{status:400});objects.set(key,options.body);await onUpload();return new Response('{}');}return objects.has(key)?new Response(corrupt?'damaged':objects.get(key)):new Response('{}',{status:404});}});
 vm.runInContext(fs.readFileSync('file-storage.js','utf8'),context);return {files:context.window.CoBridesFiles,objects,calls,credentials:()=>credentials,setUser:v=>user=v,setFailures:(v,error)=>{failures=v;if(error)networkError=error;},setCorrupt:v=>corrupt=v,setUploadHook:v=>onUpload=v};
}
test('upload is verified, private links hydrate and snapshots retain only durable references',async()=>{const a=setup(),blob=new Blob(['photo bytes'],{type:'image/jpeg'}),url=await a.files.upload(blob,'cb-inspiration','photo.jpg');assert.match(url,/https:\/\/project.supabase.co\/storage\/v1\/object\/sign\/cb-inspiration\/owner\//);assert(a.files.isUrl(url));const saved=a.files.dehydrate({media:[{data:url}]});assert.match(saved.media[0].data,/^cb-file:v1:cb-inspiration\/owner\//);assert(!JSON.stringify(saved).includes('temporary'));assert.equal((await a.files.hydrate(saved)).media[0].data,url);assert.equal(a.objects.size,1);await a.files.upload(blob,'cb-inspiration');assert.equal(a.objects.size,1);});
test('migration preserves source until upload verification and produces references in nested records',async()=>{const a=setup(),data='data:application/pdf;base64,JVBERi0xLjcK',source={documents:[{url:data}]},original=JSON.stringify(source),saved=await a.files.prepare(source);assert.equal(JSON.stringify(source),original);assert.match(saved.documents[0].url,/^cb-file:v1:cb-documents\/owner\//);assert.equal(a.objects.size,1);});
test('interrupted uploads retry; bad verification never replaces original content',async()=>{const a=setup();a.setFailures(2);await a.files.upload(new Blob(['file'],{type:'text/plain'}));assert.equal(a.calls.filter(c=>c.options?.method==='POST').length,3);const b=setup();b.setCorrupt(true);const source={url:'data:text/plain;base64,aGVsbG8='};await assert.rejects(b.files.prepare(source),/verification failed/);assert.equal(source.url,'data:text/plain;base64,aGVsbG8=');});
test('another account cannot hydrate owner references and malformed paths are rejected',async()=>{const a=setup(),url=await a.files.upload(new Blob(['file'],{type:'text/plain'})),ref=a.files.dehydrate(url);a.files.reset();a.setUser('stranger');await assert.rejects(a.files.hydrate(ref),/another account/);assert.throws(()=>a.files.parse('cb-file:v1:cb-documents/owner/../secret'),/Invalid/);});
test('unsupported content and oversized files are rejected before uploading',async()=>{const a=setup();await assert.rejects(a.files.upload(new Blob(['<script>bad</script>'],{type:'text/html'})),/supported/);await assert.rejects(a.files.upload(new Blob(['x'.repeat(20*1024*1024+1)],{type:'image/png'})),/20 MB/);assert.equal(a.objects.size,0);});
test('SQL is rerunnable and limits all file reads and inserts to authenticated owner folders',()=>{const sql=fs.readFileSync('supabase/file-storage.sql','utf8');assert(sql.includes('on conflict(id) do update'));assert.equal((sql.match(/auth.uid\(\)::text/g)||[]).length,2);assert(sql.includes('for select to authenticated'));assert(sql.includes('for insert to authenticated'));assert(sql.includes('public=false'));assert(!/create policy[^;]+for (update|delete)/i.test(sql));});

test('categorized look uploads retain durable private references across snapshots',async()=>{const a=setup(),url=await a.files.upload(new Blob(['outfit photo'],{type:'image/jpeg'}),'cb-inspiration');const payload={wardrobeLooks:[{components:{outfit:{media:{data:url}}},media:[{data:url}]}]};const saved=a.files.dehydrate(payload);assert.match(saved.wardrobeLooks[0].components.outfit.media.data,/^cb-file:v1:cb-inspiration\/owner\//);assert(!JSON.stringify(saved).includes('temporary'));const opened=await a.files.hydrate(saved);assert.equal(opened.wardrobeLooks[0].components.outfit.media.data,url);});

test('opening a media-rich workspace signs unique files in bucket batches with one verification',async()=>{const a=setup(),refs=Array.from({length:220},(_,i)=>'cb-file:v1:cb-inspiration/owner/'+i+'.jpg'),payload={visions:refs.map(data=>({media:[{data}]})),duplicate:refs[0],document:'cb-file:v1:cb-documents/owner/plan.pdf'};const opened=await a.files.hydrate(payload);assert.equal(a.credentials(),1);assert.equal(a.calls.length,4);assert(a.calls.every(c=>c.body.paths.length<=100));assert.equal(opened.duplicate,opened.visions[0].media[0].data);assert.deepEqual(JSON.parse(JSON.stringify(a.files.dehydrate(opened))),payload);assert(!JSON.stringify(payload).includes('temporary'));});


test('switching accounts during upload never returns or signs the old private photo for the new account',async()=>{
 const a=setup();a.setUploadHook(async()=>{a.files.reset();a.setUser('other-bride');});
 await assert.rejects(a.files.upload(new Blob(['private portrait'],{type:'image/jpeg'}),'cb-inspiration'),/Account changed|Sign in again/);
 assert.equal(a.calls.filter(c=>c.path?.includes('/object/sign/')).length,0);
 assert([...a.objects.keys()].every(k=>k.startsWith('cb-inspiration/owner/')));
});

test('expired authentication during upload cannot report a saved photo',async()=>{
 const a=setup();a.setUploadHook(async()=>a.setUser(null));
 await assert.rejects(a.files.upload(new Blob(['private portrait'],{type:'image/jpeg'}),'cb-inspiration'),/Sign in again/);
 assert.equal(a.calls.filter(c=>c.path?.includes('/object/sign/')).length,0);
});

test('repeated identical photo submissions share one verified upload',async()=>{
 const a=setup(),blob=new Blob(['same portrait'],{type:'image/jpeg'});
 const results=await Promise.all(Array.from({length:10},()=>a.files.upload(blob,'cb-inspiration')));
 assert.equal(new Set(results).size,1);assert.equal(a.calls.filter(c=>c.options?.method==='POST').length,1);
});

test('server-committed upload with lost response retries into one verified object',async()=>{const a=setup();a.setUploadHook(async()=>{throw Error('QA response lost after commit');});const url=await a.files.upload(new Blob(['one canonical QA upload'],{type:'text/plain'}));assert.equal(a.objects.size,1);assert.equal(a.calls.filter(c=>c.options?.method==='POST').length,2);assert.match(a.files.dehydrate(url),/^cb-file:v1:cb-documents\/owner\//);});

test('exhausted upload timeouts explain recovery and release the retry job',async()=>{const a=setup(),file=new Blob(['QA timeout retry'],{type:'text/plain'});a.setFailures(3,Object.assign(Error('signal timed out'),{name:'TimeoutError'}));await assert.rejects(a.files.upload(file),/transfer timed out.*original file is safe.*retry/i);assert.equal(a.calls.filter(c=>c.options?.method==='POST').length,3);assert.equal(a.objects.size,0);const url=await a.files.upload(file);assert.match(a.files.dehydrate(url),/^cb-file:v1:/);assert.equal(a.objects.size,1);});
