import {createInterface} from 'node:readline';
import {spawn} from 'node:child_process';
import {join,resolve} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {config,connection,scope,file} from './map-config.mjs';
import {follower} from '../../studio-web/follow.mjs';

const root=resolve(import.meta.dirname,'../..');
const url='http://127.0.0.1:18780/';
const tools=[
  ['read_selection','Import the current online Minecraft player’s WorldEdit cuboid as a local block model. Does not start a web server.'],
  ['show_map','When a visual preview is useful, start or reuse the local live map viewer and return the URL. No game edits.']
].map(([name,description])=>({name,description,annotations:{readOnlyHint:name==='read_selection',destructiveHint:false,idempotentHint:true},inputSchema:{type:'object',properties:{},additionalProperties:false}}));
function feedFor(cfg){
  const dir=join(process.env.ARCHIVOX_HOME||join(root,'.archivox-live'),'maps',scope(cfg),String(process.pid));
  return {dir,feed:follower({call:connection(cfg),player:cfg.player,dir,scope:scope(cfg)})};
}
async function host(){
  const {startStudio}=await import('../../studio-web/server.mjs');
  let feed,key,stamp=Date.now(),timer;
  async function refresh(){
    try{
      const cfg=await config();
      if(scope(cfg)!==key){feed?.close();key=scope(cfg);feed=feedFor(cfg).feed;feed.start()}
    }catch{feed?.close();feed=null;key=null}
  }
  await refresh();
  const server=await startStudio({mapOnly:true,feed:{
    start(){timer=setInterval(refresh,2500)},
    close(){clearInterval(timer);feed?.close()},
    get:k=>feed?.get(k),
    status(){stamp=Date.now();return {...(feed?.status()||{message:'检查本地插件配置'}),viewer:'archivox-map',scope:key}}
  }});
  setInterval(()=>{if(Date.now()-stamp>600000)server.close()},30000).unref();
}
async function probe(){
  try{
    const r=await fetch(url+'sync',{signal:AbortSignal.timeout(1500),redirect:'error'});
    const state=await r.json();
    return state.viewer==='archivox-map'?state:false;
  }catch{return null}
}
async function show(cfg){
  let s=await probe();
  if(s===null){
    const child=spawn(process.execPath,[import.meta.filename,'--viewer'],{cwd:root,windowsHide:true,detached:true,stdio:'ignore'});
    child.unref();
  }
  for(let i=0;i<35;i++){
    if(s===false)throw Error('预览端口正被其他服务占用');
    if(s?.scope===scope(cfg)&&s.message!=='等待连接'&&(!s.online||s.revision||i>=12))return {url,status:s.message,player:s.player||cfg.player||'auto'};
    await wait(200);s=await probe();
  }
  throw Error('本地预览启动失败');
}
async function invoke({name,arguments:args={}}){
  if(Object.keys(args).length)throw Error('请通过本地插件配置设置地址与玩家');
  const cfg=await config();
  if(name==='show_map')return show(cfg);
  if(name!=='read_selection')throw Error('Unknown tool');
  const {feed,dir}=feedFor(cfg);
  await feed.tick();await wait(450);await feed.tick();
  const data=feed.get('source');
  if(!data)throw Error(feed.status().message+' · '+file);
  const {blocks,...summary}=data;
  const path=join(dir,'selection.json');
  return {...summary,count:blocks.length,size:data.max.map((x,i)=>x-data.min[i]+1),path};
}
async function serve(){
  const send=msg=>console.log(JSON.stringify({jsonrpc:'2.0',...msg}));
  for await(const line of createInterface({input:process.stdin})){
    let id=null;
    try{
      const msg=JSON.parse(line);
      if(msg.id===undefined)continue;
      id=msg.id;
      if(msg.method==='initialize'){
        const v=msg.params?.protocolVersion;
        const protocolVersion=['2025-11-25','2025-06-18','2025-03-26','2024-11-05'].includes(v)?v:'2025-11-25';
        send({id,result:{protocolVersion,capabilities:{tools:{}},serverInfo:{name:'archivox-map',version:'1.0.0'}}});
      }else if(msg.method==='ping')send({id,result:{}});
      else if(msg.method==='tools/list')send({id,result:{tools}});
      else if(msg.method==='tools/call'){
        try{send({id,result:{content:[{type:'text',text:JSON.stringify(await invoke(msg.params))}]}})}
        catch(e){send({id,result:{isError:true,content:[{type:'text',text:e.message}]}})}
      }else send({id,error:{code:-32601,message:'Method not found'}});
    }catch{send({id,error:{code:-32700,message:'Parse error'}})}
  }
}
if(process.argv.includes('--viewer'))await host();else await serve();
