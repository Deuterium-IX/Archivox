import {catalog,snapshot,propose,extract} from './terrain.mjs';
import {createServer} from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {join,extname} from 'node:path';
import {randomBytes} from 'node:crypto';

const home=import.meta.dirname;
const three=join(home,'../apps/studio/node_modules/three');
const gallery={v1:join(home,'../../gallery'),v2:join(home,'../../gallery-v2')};
const files=new Map(['index.html','ui.js','scene.js','style.css'].map(file=>['/'+file,join(home,file)]));
files.set('/three.module.js',join(three,'build/three.module.js'));
files.set('/three.core.js',join(three,'build/three.core.js'));
files.set('/orbit.js',join(three,'examples/jsm/controls/OrbitControls.js'));
const mime={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.json':'application/json','.jpg':'image/jpeg','.png':'image/png'};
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

export function validate({action,id,dimension,min,max,wish,player}){
  if(action==='massing'&&typeof wish==='string'&&wish.trim()&&wish.length<=220)return {action,wish:wish.trim()};
  if(action==='extract')return {action};
  if(action==='status')return {action};
  if(action==='selection' && typeof player==='string'&&/^[A-Za-z0-9_]{1,16}$/.test(player))return {action,player};
  if(['build','undo'].includes(action)&&typeof id==='string'&&/^[a-f0-9-]{36}$/i.test(id))return {action,id};
  const point=p=>Array.isArray(p)&&p.length===3&&p.every(n=>Number.isInteger(n)&&Math.abs(n)<=30000000);
  if((action==='scan'||action==='plan'&&typeof wish==='string'&&wish.trim()&&wish.length<=220&&!/[\x00-\x1f]/.test(wish))&&
     typeof dimension==='string'&&/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(dimension)&&dimension.length<=100&&point(min)&&point(max)&&min.every((x,i)=>x<=max[i]))
    return action==='scan'?{action,dimension,min,max}:{action,wish:wish.trim(),dimension,min,max};
  throw Error('请检查坐标、玩家名和愿望');
}

export async function startStudio({port=18780,command}={}){
const authority='127.0.0.1:'+port;
let busy=false;
async function handle(req,res){
  const nonce=randomBytes(18).toString('base64');
  const send=(status,obj)=>res.writeHead(status,{'Content-Type':'application/json'}).end(JSON.stringify(obj));
  res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'nonce-"+nonce+"'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'");
  if(req.headers.host!==authority||req.headers.origin&&req.headers.origin!=='http://'+authority)return send(403,{error:'仅允许本机工作台访问'});
  const path=req.url.split('?')[0];
  if(req.method==='POST'&&path==='/command'){
    if(req.headers.origin!=='http://'+authority||req.headers['content-type']!=='application/json'||req.headers['x-archivox']!=='studio')return send(403,{error:'来源不匹配'});
    let body='';
    req.setEncoding('utf8');
    for await(const chunk of req){
      body+=chunk;
      if(body.length>4096)return send(413,{error:'请求过长'});
    }
    let task;
    try{task=validate(JSON.parse(body))}catch{return send(400,{error:'请检查坐标、玩家名和愿望'})}
    const lock=!['status','selection'].includes(task.action);
    if(lock&&busy)return send(409,{error:'正在执行另一项任务'});
    if(lock)busy=true;
    try{
      if(task.action==='extract')return send(200,await extract());
      if(task.action==='massing')return send(200,await propose(task.wish));
      command??=(await import('../packages/live-agent/web-live.mjs')).command;
      const result=await command(task);
      return send(200,result);
    }catch(e){
      if(task.action==='status')return send(200,{online:false});
      const msg=String(e.message).slice(0,300);
      return send(400,{error:/token|password|bearer|credential|module/i.test(msg)?'实时服务未连接，请检查桥接进程':msg});
    }finally{if(lock)busy=false}
  }
  if(req.method!=='GET'&&req.method!=='HEAD')return send(405,{});
  if(path==='/catalog')return send(200,{...await catalog(),v1:await describe(gallery.v1),v2:await describe(gallery.v2)});
  const layer=/^\/(land|estate|draft|roads)\/site\.json$/.exec(path);
  if(layer)return send(200,await snapshot(layer[1]));
  if(/^\/(?:before-(?:9|10|11)|after-(?:[0-9]|1[0-3]))\.png$/.test(path)){
    const png=await readFile(join(home,'../../alpine',path.slice(1)));
    res.writeHead(200,{'Content-Type':'image/png'});return res.end(png);
  }
  let file=files.get(path==='/'?'/index.html':path);
  const media=/^\/(v1|v2)\/(site\.json|vienna\.jpg|(?:[a-z0-9-]+|render\/[a-z-]+)\.png|[a-f0-9-]{36}\.schem)$/.exec(path);
  if(media){
    const [,key,name]=media;
    if(['site.json','vienna.jpg',...photos.concat(renders).map(n=>n+'.png')].includes(name)||name.endsWith('.schem'))
      file=join(gallery[key],name);
  }
  if(!file)return send(404,{});
  let data=await readFile(file);
  if(file.endsWith('.html'))data=Buffer.from(data.toString().replace('NONCE',nonce));
  res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Content-Length':data.length});
  res.end(req.method==='HEAD'?null:data);
}
  const server=createServer((req,res)=>handle(req,res).catch(()=>{if(!res.headersSent)res.writeHead(404);res.end()}));
  await new Promise((resolve,reject)=>server.once('error',reject).listen(port,'127.0.0.1',resolve));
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
