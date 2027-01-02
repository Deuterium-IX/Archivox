// Standalone loopback test world. Never used by the normal /wish worker.
import {readFile,rename} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {request} from './live.mjs';
import {startFixture} from './fixture-server.mjs';

const {cwd,dir,send,signal,ready,close}=await startFixture('alpine',{world:'alpine-lake'});
try{
  await ready(()=>request('poll',{}),420);
  for(const line of ['gamerule randomTickSpeed 0','gamerule doMobSpawning false','gamerule doWeatherCycle false','gamerule doDaylightCycle false','time set 2200','weather clear','forceload add -224 -192 31 63'])send(line);
  const {attachSession}=await import('./map-session.mjs');
  globalThis[Symbol.for('archivox.map.session')]=await attachSession();
  console.log('ALPINE_READY');
  while(!signal.aborted){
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
  try{await globalThis[Symbol.for('archivox.map.session')]?.()}
  finally{await close()}
}
