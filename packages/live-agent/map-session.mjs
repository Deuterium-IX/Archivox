// Local test launchers keep the admin credential in their own process. Only
// the active player's selection may be read through this temporary adapter.
import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {mkdir,readFile,rm,writeFile,rename} from 'node:fs/promises';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {request} from './live.mjs';

const dir=join(process.env.LOCALAPPDATA||homedir(),'ArchivoxMap');
const path=join(dir,'session.json');
export async function attachSession(call=request,player=process.env.ARCHIVOX_PLAYER){
  const token=randomBytes(32).toString('hex');
  const server=createServer(async(req,res)=>{
    const send=(status,data)=>res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(data));
    if(req.method!=='POST'||req.headers.origin||req.headers.authorization!=='Bearer '+token)return send(403,{});
    try{
      let text='';
      for await(const chunk of req){text+=chunk;if(text.length>2048)return send(413,{})}
      const input=JSON.parse(text);
      const name=player||input.player;
      if(name&&!/^[a-zA-Z0-9_]{1,16}$/.test(name))return send(400,{error:'Player is offline'});
      const actor=await call('player',name?{player:name}:{});
      if(req.url==='/player')return send(200,actor);
      if(!['/selection','/scan'].includes(req.url))return send(404,{});
      const box=await call('selection',{player:actor.player});
      if(req.url==='/selection')return send(200,box);
      if(['dimension','min','max'].some(k=>JSON.stringify(box[k])!==JSON.stringify(input[k])))throw Error('changed');
      send(200,await call('scan',box));
    }catch(e){send(400,{error:/operator|online|cuboid|WorldEdit|loaded|changed/i.test(e.message)?e.message.slice(0,150):'Map unavailable'})}
  });
  await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
  server.unref();
  await mkdir(dir,{recursive:true,mode:0o700});
  const temp=path+'.'+process.pid;
  await writeFile(temp,JSON.stringify({port:server.address().port,token}),{mode:0o600});
  await rename(temp,path);
  return async()=>{
    server.close();server.closeAllConnections();
    if(await readFile(path,'utf8').then(s=>JSON.parse(s).token===token).catch(()=>false))await rm(path,{force:true});
  };
}
export async function mapRequest(route,data){
  if(!['player','selection','scan'].includes(route))throw Error('Read only');
  const {port,token}=JSON.parse(await readFile(path,'utf8'));
  return request(route,data,{ARCHIVOX_TOKEN:token,ARCHIVOX_PORT:port});
}
