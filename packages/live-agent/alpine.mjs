// Standalone loopback test world. Never used by the normal /wish worker.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {readFile,mkdir,rename} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {request} from './live.mjs';
import assert from 'node:assert/strict';

const cwd=resolve('../dx-alpine'),dir=resolve('../dx-client/archivox-camera');
const props=await readFile(join(cwd,'server.properties'),'utf8');
for(const s of ['server-ip=127.0.0.1','server-port=25590','max-players=1','gamemode=spectator','online-mode=false','level-type=minecraft\\:normal']){
  const lines=props.split(/\r?\n/).filter(l=>l.startsWith(s.split('=')[0]+'='));
  assert.deepEqual(lines,[s],'Only the isolated dx-alpine server is supported');
}
await mkdir(dir,{recursive:true});
const stamp=Date.now(),token=randomBytes(32).toString('hex');
process.env.ARCHIVOX_TOKEN=token;
process.env.ARCHIVOX_PORT='18778';
const env=Object.fromEntries(['SystemRoot','Path','USERPROFILE','APPDATA','LOCALAPPDATA','TEMP','TMP','ARCHIVOX_PORT','ARCHIVOX_TOKEN'].map(k=>[k,process.env[k]]));
const java=join(process.env.JAVA_HOME,'bin/java.exe');
const server=spawn(java,['-Xms1G','-Xmx9G','-Djava.awt.headless=true','-Dfile.encoding=UTF-8','-Dstdout.encoding=UTF-8','-Duser.language=en','-Djdk.net.hosts.file=local.hosts','@libraries/net/neoforged/neoforge/21.1.248/win_args.txt','nogui','--world','alpine-lake'],{cwd,env,windowsHide:true,stdio:['pipe','inherit','inherit']});
const end=once(server,'exit');
server.stdin.on('error',()=>{});
const send=line=>server.stdin.write(line+'\n');
process.once('SIGINT',()=>send('stop'));

try{
  for(let i=0;i<420&&server.exitCode===null;i++){
    try{await request('poll',{});break}catch{await wait(1000)}
  }
  for(const line of ['gamerule randomTickSpeed 0','gamerule doMobSpawning false','gamerule doWeatherCycle false','gamerule doDaylightCycle false','time set 2200','weather clear','forceload add -224 -192 31 63'])send(line);
  const {attachSession}=await import('./map-session.mjs');
  globalThis[Symbol.for('archivox.map.session')]=await attachSession(request,'AxCamera');
  console.log('ALPINE_READY');
  while(server.exitCode===null){
    const path=join(cwd,'task.json');
    let task;
    try{task=JSON.parse(await readFile(path,'utf8'));await rename(path,path+'.'+Date.now())}
    catch{await wait(450);continue}
    if(task.stop)break;
    try{
      const {dispatch}=await import('./expedition.mjs?stamp='+Date.now());
      await dispatch({task,request,send,dir,out:resolve('../alpine')});
      console.log('ALPINE_DONE',task);
    }catch(e){console.error('ALPINE_ERROR',e)}
  }
}finally{
  if(server.exitCode===null)send('stop');
  await globalThis[Symbol.for('archivox.map.session')]?.();
  await end;
}
