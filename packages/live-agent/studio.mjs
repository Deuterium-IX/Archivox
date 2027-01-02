// Standalone loopback test world. Never used by the normal /wish worker.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {readFile,mkdir,rename} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {request} from './live.mjs';
import {createInterface} from 'node:readline/promises';
import assert from 'node:assert/strict';

const cwd=resolve('../dx-studio'),dir=resolve('../dx-client/archivox-camera');
const props=await readFile(join(cwd,'server.properties'),'utf8');
for(const s of ['server-ip=127.0.0.1','server-port=25590','max-players=1','gamemode=spectator','online-mode=false','level-type=minecraft\\:flat']){
  const lines=props.split(/\r?\n/).filter(l=>l.startsWith(s.split('=')[0]+'='));
  assert.deepEqual(lines,[s],'Only the isolated dx-studio server is supported');
}
await mkdir(dir,{recursive:true});
const stamp=Date.now(),token=randomBytes(32).toString('hex');
process.env.ARCHIVOX_TOKEN=token;
process.env.ARCHIVOX_PORT='18778';
const env=Object.fromEntries(['SystemRoot','Path','USERPROFILE','APPDATA','LOCALAPPDATA','TEMP','TMP','ARCHIVOX_PORT','ARCHIVOX_TOKEN'].map(k=>[k,process.env[k]]));
const votive=process.argv.includes('--votive');
const large=votive||process.argv.includes('--cathedral');
if(large)env.ARCHIVOX_CATHEDRAL=votive?'2':'1';
const java=join(process.env.JAVA_HOME,'bin/java.exe');
const server=spawn(java,['-Xms1G','-Xmx6G','-Djava.awt.headless=true','-Dfile.encoding=UTF-8','-Dstdout.encoding=UTF-8','-Duser.language=en','-Djdk.net.hosts.file=local.hosts','@libraries/net/neoforged/neoforge/21.1.248/win_args.txt','nogui','--world','ax-studio-'+stamp],{cwd,env,windowsHide:true,stdio:['pipe','inherit','inherit']});
const end=once(server,'exit');
server.stdin.on('error',()=>{});
const send=line=>server.stdin.write(line+'\n');
process.once('SIGINT',()=>send('stop'));
const box=votive?{dimension:'minecraft:overworld',min:[0,-61,0],max:[95,50,127]}:large?{dimension:'minecraft:overworld',min:[0,-61,0],max:[79,26,95]}:{dimension:'minecraft:overworld',min:[0,-64,0],max:[31,-25,31]};
async function ready(){
  for(let n=0;n<360&&server.exitCode===null;n++){
    try{await request('poll',{});return}catch{await wait(1000)}
  }
  throw Error('Studio server unavailable');
}
try{
  await ready();
  for(const line of [votive?'forceload add -32 -64 127 127':large?'forceload add -32 -64 111 111':'forceload add 0 0 31 31','gamerule randomTickSpeed 0','gamerule doMobSpawning false','gamerule doDaylightCycle false','gamerule doWeatherCycle false','weather clear','time set 2000','setworldspawn 16 -60 16'])send(line);
  await wait(2500);
  if(!large){
    send('fill 0 -61 0 31 -58 31 minecraft:dirt');
    send('fill 0 -57 0 31 -57 31 minecraft:grass_block');
    send('fill 0 -57 0 1 -57 31 minecraft:water');
    for(const [x,z] of [[4,4],[27,5],[26,27]]){
      send('fill '+x+' -56 '+z+' '+x+' -53 '+z+' minecraft:birch_log');
      send('fill '+(x-2)+' -52 '+(z-2)+' '+(x+2)+' -50 '+(z+2)+' minecraft:birch_leaves[persistent=true]');
    }
  }
  await wait(2000);
  const baseline=await request('scan',box);
  if(!large)assert(baseline.blocks.some(b=>b[3].startsWith('minecraft:birch_leaves')));
  console.log('STUDIO_READY',stamp);
  const single=!process.argv.includes('--listen');
  while(server.exitCode===null){
    let input={wish:process.env.ARCHIVOX_STUDIO_WISH||(large?undefined:process.argv[2]),keep:process.env.ARCHIVOX_STUDIO_KEEP==='1'};
    if(!single){
      const path=join(cwd,'run.json');
      try{input=JSON.parse(await readFile(path,'utf8'));await rename(path,path+'.'+Date.now())}
      catch{await wait(500);continue}
    }
    if(input.stop)break;
    try{
      const {inspectWorld}=await import((votive?(input.axe?'./axe-run.mjs':'./vienna-run.mjs'):large?'./cathedral-run.mjs':'./inspect-world.mjs')+'?run='+Date.now());
      await inspectWorld({request,send,box,baseline,dir,input});
      if(single&&input.keep){
        const reader=createInterface({input:process.stdin,output:process.stdout});
        try{await reader.question('按回车保存当前独立世界并退出拍摄服。')}finally{reader.close()}
      }
    }catch(e){if(single)throw e;console.error('STUDIO_ERROR',e)}
    if(single)break;
  }
}finally{
  if(server.exitCode===null)send('stop');
  await end;
}
