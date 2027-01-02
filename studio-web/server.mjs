import {catalog,snapshot} from './terrain.mjs';
import {follower} from './follow.mjs';
import {createServer} from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {join,extname} from 'node:path';
import {randomBytes} from 'node:crypto';

const home=import.meta.dirname;
const three=join(home,'../apps/studio/node_modules/three');
const gallery={v1:join(home,'../../gallery'),v2:join(home,'../../gallery-v2')};
const files=new Map(['index.html','ui.js','scene.js','surface.js','style.css','map.html','map.js','map.css'].map(file=>['/'+file,join(home,file)]));
files.set('/mark.svg',join(home,'mark.svg'));
files.set('/three.module.js',join(three,'build/three.module.js'));
files.set('/three.core.js',join(three,'build/three.core.js'));
files.set('/orbit.js',join(three,'examples/jsm/controls/OrbitControls.js'));
const mime={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.json':'application/json','.jpg':'image/jpeg','.png':'image/png'};
mime['.svg']='image/svg+xml';
const photos=['facade','nave','altar','rose','rose-night','buttresses','dusk','shore',...Array.from({length:8},(_,i)=>'survey-'+i)];
const renders=['cover','front','nave','dusk','altar','loft','transept'].map(name=>'render/'+name);
async function json(path){
  try{return JSON.parse(await readFile(path,'utf8'))}catch{return null}
}
async function describe(folder){
  const site=await stat(join(folder,'site.json')).catch(()=>null);
  if(!site)return null;
  const receipt=await json(join(folder,'receipt.json'));
  const id=/^[0-9a-f-]{36}$/.test(receipt?.id)?receipt.id:null;
  const trials=id?await json(join(folder,id+'.trials.json')):null;
  const images=(await Promise.all([...photos,...renders].map(name=>stat(join(folder,name+'.png')).then(()=>name).catch(()=>null)))).filter(Boolean);
  const design=await json(join(folder,'design.json'));
  return {stamp:site.mtimeMs,count:receipt?.count,summary:receipt?.summary,verified:receipt?.verified,
    research:design?.research,inferred:design?.inferred,
    selected:receipt?.selected,id,images,trials:trials?.details?.map(({score,visual,count,localEdits})=>({score,visual,count,localEdits}))};
}

export async function startStudio({port=18780,feed=follower(),mapOnly=false}={}){
const authority='127.0.0.1:'+port;
async function handle(req,res){
  const nonce=randomBytes(18).toString('base64');
  const send=(status,obj)=>{
    const bytes=Buffer.from(JSON.stringify(obj));
    res.writeHead(status,{'Content-Type':'application/json','Content-Length':bytes.length}).end(bytes);
  };
  res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'nonce-"+nonce+"'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'");
  if(req.headers.host!==authority||req.headers.origin&&req.headers.origin!=='http://'+authority)return send(403,{error:'仅允许本机工作台访问'});
  const path=req.url.split('?')[0];
  if(mapOnly&&feed.operation){
    if(req.method==='GET'&&path==='/surface'){
      const data=feed.get('source');
      const matches=()=>data?.revision&&data.revision===new URLSearchParams(req.url.split('?')[1]).get('revision');
      if(!matches())return send(409,{});
      const {surface}=await import('./surface.mjs');
      const result=await surface(data.blocks);
      if(feed.get('source')?.revision!==data.revision)return send(409,{});
      return send(200,result);
    }
    if(req.method==='GET'&&/^\/material-icon\/[a-f0-9]{64}\.png$/.test(path)){
      const {iconFile}=await import('../packages/live-agent/materials.mjs');
      const image=await iconFile(path);
      if(!image)return send(404,{});
      const data=await readFile(image);
      res.writeHead(200,{'Content-Type':'image/png','Cache-Control':'private, max-age=86400, immutable'});
      return res.end(data);
    }
    if(path==='/library'&&req.method==='GET'){
      try{return send(200,await feed.operation('library'))}catch(e){return send(400,{error:e.message})}
    }
    if(req.method==='POST'&&['/pair','/switch','/save','/edit','/refresh','/delete','/lock','/renew','/unlock','/singleplayer','/materials','/material-policy','/history','/compare','/animation','/undo','/redo'].includes(path)){
      if(req.headers.origin!=='http://'+authority||req.headers['x-archivox']!=='map'||req.headers['content-type']?.split(';')[0]!=='application/json')return send(403,{error:'请使用本机网页'});
      let body='';req.setEncoding('utf8');
      for await(const chunk of req){body+=chunk;if(body.length>4096)return send(413,{error:'输入过长'})}
      try{
        const args=JSON.parse(body);
        if(path==='/singleplayer'){
          const {createSingleplayer}=await import('../packages/live-agent/singleplayer.mjs');
          return send(200,await createSingleplayer(feed,args));
        }
        if(path==='/materials'){
          const {materialPage}=await import('../packages/live-agent/materials.mjs');
          return send(200,await materialPage(await feed.operation('materials',{}),args));
        }
        return send(200,await feed.operation(path.slice(1),args));
      }
      catch(e){return send(400,{error:e instanceof SyntaxError?'请求格式错误':e.message})}
    }
  }
  if(req.method!=='GET'&&req.method!=='HEAD')return send(405,{});
  if(path==='/sync')return send(200,feed.status());
  const live=/^\/(source|proposal)\/site\.json$/.exec(path);
  if(live){
    const result=feed.get(live[1]);
    return result?send(200,result):send(404,{});
  }
  if(mapOnly){
    if(path==='/catalog')return send(200,{});
    if(['/index.html','/ui.js','/style.css'].includes(path)||!files.has(path)&&path!=='/')return send(404,{});
  }
  if(path==='/catalog')return send(200,{...await catalog(),v1:await describe(gallery.v1),v2:await describe(gallery.v2)});
  const layer=/^\/(land|estate|draft|roads)\/site\.json$/.exec(path);
  if(layer)return send(200,await snapshot(layer[1]));
  if(/^\/(?:before-(?:9|10|11)|after-(?:[0-9]|1[0-3]))\.png$/.test(path)){
    const png=await readFile(join(home,'../../alpine',path.slice(1)));
    res.writeHead(200,{'Content-Type':'image/png'});return res.end(png);
  }
  let file=files.get(path==='/'?(mapOnly?'/map.html':'/index.html'):path);
  const media=/^\/(v1|v2)\/(site\.json|vienna\.jpg|(?:[a-z0-9-]+|render\/[a-z-]+)\.png|[a-f0-9-]{36}\.schem)$/.exec(path);
  if(media){
    const [,key,name]=media;
    if(['site.json','vienna.jpg',...photos.concat(renders).map(n=>n+'.png')].includes(name)||name.endsWith('.schem'))
      file=join(gallery[key],name);
  }
  if(!file)return send(404,{});
  let data=await readFile(file);
  if(file.endsWith('.html'))data=Buffer.from(data.toString().replace('NONCE',nonce).replace('<body>',mapOnly?'<body class="map-only">':'<body>'));
  res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Content-Length':data.length});
  res.end(req.method==='HEAD'?null:data);
}
  const server=createServer((req,res)=>handle(req,res).catch(()=>{if(!res.headersSent)res.writeHead(404);res.end()}));
  await new Promise((resolve,reject)=>server.once('error',reject).listen(port,'127.0.0.1',resolve));
  server.once('close',()=>feed.close());
  feed.start();
  console.log('Archivox Live · http://'+authority+'/');
  return server;
}
if(import.meta.main){
  try{await startStudio()}
  catch(e){
    if(e.code!=='EADDRINUSE')throw e;
    const response=await fetch('http://127.0.0.1:18780/catalog',{redirect:'error',signal:AbortSignal.timeout(3000)});
    const data=await response.json();
    if(!response.ok||!Object.hasOwn(data,'v1')||!Object.hasOwn(data,'v2'))throw e;
    console.log('工作台已启动 http://127.0.0.1:18780/');
  }
}
