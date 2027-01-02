import {homedir} from 'node:os';
import {join} from 'node:path';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {mapRequest} from './map-session.mjs';

const home=process.env.CODEX_HOME||join(homedir(),'.codex');
export const file=join(home,'archivox-map.json');
export function settings({server='local',player=''}={}){
  if(typeof player!=='string'||!/^([A-Za-z0-9_]{1,16})?$/.test(player))throw Error('玩家 ID 应为 1 至 16 个字母、数字或下划线，留空自动识别');
  if(server!=='local'){
    let url;
    try{url=new URL(server)}catch{throw Error('请填写桥接服务 URL，或填 local')}
    if(url.username||url.password||url.search||url.hash||url.pathname!=='/'||
       !(url.protocol==='https:'||url.protocol==='http:'&&['127.0.0.1','[::1]'].includes(url.hostname)))
      throw Error('只支持 HTTPS 桥接地址或本机回环地址，请勿填写密钥');
    server=url.origin;
  }
  return {server,player};
}
export async function config(){
  try{return settings(JSON.parse(await readFile(file,'utf8')))}
  catch(e){if(e.code==='ENOENT')return settings();throw Error('请检查本机 archivox-map.json 的服务器地址与玩家 ID')}
}
export function connection({server,player}){
  return async(route,data)=>{
    if(!['player','selection','scan'].includes(route))throw Error('Read only');
    let result;
    if(server==='local')result=await mapRequest(route,player?{...data,player}:data);
    else {
      const token=process.env.ARCHIVOX_MAP_TOKEN;
      if(!token||token.length<16||process.env.ARCHIVOX_MAP_ORIGIN!==server)throw Error('credential');
      const r=await fetch(server+'/'+route,{method:'POST',redirect:'error',signal:AbortSignal.timeout(45000),
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(data)});
      const body=await r.json();
      if(!r.ok||body.error)throw Error(body.error||'Map unavailable');
      result=body;
    }
    if(route==='player'&&player&&result.player.toLowerCase()!==player.toLowerCase())throw Error('Player is offline');
    return result;
  };
}
export const scope=cfg=>createHash('sha256').update(JSON.stringify(cfg)).digest('hex').slice(0,20);
if(import.meta.main){
  const [server,player]=process.argv.slice(2);
  const old=await config();
  const data=settings({server:server??old.server,player:player==='auto'?'':player??old.player});
  await mkdir(home,{recursive:true});
  await writeFile(file,JSON.stringify(data,null,2)+'\n',{mode:0o600});
  console.log(file,data);
}
