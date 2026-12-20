const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{webcrypto}=require('node:crypto');
const MB=1024*1024;
function setup(options={}){
 let user='owner',token='first',sent=0,blobSize=0,bucket='',path='',lost=false,files;
 const requests=[],chunks=[],parts=[],objects=new Map();
 const auth={current:async()=>user?{user:{id:user},access_token:token}:null,config:async()=>({url:'https://project.supabase.co',key:'public-key'}),request:async(route,body)=>route.includes('/object/sign/')?{signedURL:'/object/sign/'+bucket+'/'+path+'?token=temporary'}:{}};
 const node=()=>({style:{},setAttribute(){},hidden:false,textContent:''});
 const context=vm.createContext({window:{},CoBridesAuth:auth,Blob,URL,AbortSignal,btoa,crypto:webcrypto,document:{createElement:node,body:{append(){}}},fetch:async(url,request={})=>{
  requests.push({url,method:request.method||'GET',headers:request.headers});
  if(request.method==='POST'&&url.endsWith('/upload/resumable')){
   assert.equal(new URL(url).hostname,'project.storage.supabase.co');assert.equal(request.headers['x-upsert'],'false');assert.equal(request.redirect,'error');
   blobSize=Number(request.headers['Upload-Length']);const meta=Object.fromEntries(request.headers['Upload-Metadata'].split(',').map(s=>{const [k,v]=s.split(' ');return[k,atob(v)];}));bucket=meta.bucketName;path=meta.objectName;
   return new Response(null,{status:201,headers:{Location:options.foreignLocation?'https://untrusted.invalid/upload/1':'/storage/v1/upload/resumable/qa-upload'}});
  }
  if(request.method==='PATCH'){
   assert.equal(request.headers['Tus-Resumable'],'1.0.0');assert.equal(request.headers['Content-Type'],'application/offset+octet-stream');assert.equal(Number(request.headers['Upload-Offset']),sent);assert.equal(request.headers.Authorization,'Bearer '+token);
   const bytes=await request.body.arrayBuffer();assert(bytes.byteLength===6*MB||sent+bytes.byteLength===blobSize);chunks.push(bytes.byteLength);parts.push(bytes);sent+=bytes.byteLength;
   if(sent===blobSize)objects.set(bucket+'/'+path,new Blob(parts));
   if(options.rotate)token='rotated';
   if(options.changeAccount){files.reset();user='another-account';}
   if(options.lostAck&&!lost){lost=true;throw Error('response lost after server commit');}
   return new Response(null,{status:204,headers:{'Upload-Offset':String(sent)}});
  }
  if(request.method==='HEAD')return new Response(null,{status:200,headers:{'Upload-Offset':String(sent)}});
  const key=url.split('/object/authenticated/')[1];return objects.has(key)?new Response(objects.get(key)):new Response(null,{status:404});
 }});
 vm.runInContext(fs.readFileSync('file-storage.js','utf8'),context);files=context.window.CoBridesFiles;return{files,requests,chunks,objects};
}
test('exact 20 MB uses four TUS chunks and returns only after hash verification',async()=>{const a=setup(),url=await a.files.upload(new Blob([new Uint8Array(20*MB).fill(65)],{type:'text/plain'}));assert.deepEqual(a.chunks,[6*MB,6*MB,6*MB,2*MB]);assert.equal(a.objects.size,1);assert.match(a.files.dehydrate(url),/^cb-file:v1:cb-documents\/owner\//);assert.equal(a.requests.filter(x=>x.method==='POST').length,1);assert.equal(a.requests.filter(x=>x.method==='GET').length,1);});
test('lost chunk acknowledgement resumes at the server offset without duplicating bytes',async()=>{const a=setup({lostAck:true});await a.files.upload(new Blob([new Uint8Array(7*MB).fill(66)],{type:'text/plain'}));assert.deepEqual(a.chunks,[6*MB,MB]);assert.equal(a.requests.filter(x=>x.method==='HEAD').length,1);assert.equal(a.objects.size,1);});
test('resumable chunks use refreshed credentials and stop on account change',async()=>{const a=setup({rotate:true});await a.files.upload(new Blob([new Uint8Array(7*MB).fill(67)],{type:'text/plain'}));assert.deepEqual(a.requests.filter(x=>x.method==='PATCH').map(x=>x.headers.Authorization),['Bearer first','Bearer rotated']);const b=setup({changeAccount:true});await assert.rejects(b.files.upload(new Blob([new Uint8Array(7*MB).fill(68)],{type:'text/plain'})),/Account changed|Sign in again/);assert.equal(b.requests.filter(x=>x.method==='PATCH').length,1);assert.equal(b.objects.size,0);});
test('an untrusted TUS Location cannot receive authentication credentials',async()=>{const a=setup({foreignLocation:true});await assert.rejects(a.files.upload(new Blob([new Uint8Array(7*MB).fill(69)],{type:'text/plain'})),/Invalid upload destination/);assert.equal(a.requests.length,1);assert.equal(a.requests.filter(x=>x.url.includes('untrusted')).length,0);});
