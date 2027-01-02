// Only publish the loopback endpoint. No administrator capability is exported.
import {mkdir,readFile,rm,writeFile,rename} from 'node:fs/promises';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {randomUUID} from 'node:crypto';
const dir=join(process.env.LOCALAPPDATA||homedir(),'ArchivoxMap');
const path=join(dir,'bridge.json');
export async function attachSession(){
  const text=JSON.stringify({port:Number(process.env.ARCHIVOX_PORT||18765),session:randomUUID()});
  await mkdir(dir,{recursive:true,mode:0o700});
  const temp=path+'.'+process.pid;
  await writeFile(temp,text,{mode:0o600});
  await rename(temp,path);
  return async()=>{
    if(await readFile(path,'utf8').catch(()=>null)===text)await rm(path,{force:true});
  };
}
export async function localAddress(){
  const {port}=JSON.parse(await readFile(path,'utf8'));
  if(!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid bridge address');
  return 'http://127.0.0.1:'+port;
}
