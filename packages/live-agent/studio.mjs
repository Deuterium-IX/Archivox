// Standalone loopback test world. Never used by the normal /wish worker.
import {readFile,rename} from 'node:fs/promises';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {request} from './live.mjs';
import {createInterface} from 'node:readline/promises';
import assert from 'node:assert/strict';
import {startFixture,plantBirches} from './fixture-server.mjs';

const stamp=Date.now();
const votive=process.argv.includes('--votive');
const large=votive||process.argv.includes('--cathedral');
const {cwd,dir,send,signal,ready,close}=await startFixture('studio',{
  world:'ax-studio-'+stamp,cathedral:large?(votive?'2':'1'):undefined
});
const box=votive?{dimension:'minecraft:overworld',min:[0,-61,0],max:[95,50,127]}:large?{dimension:'minecraft:overworld',min:[0,-61,0],max:[79,26,95]}:{dimension:'minecraft:overworld',min:[0,-64,0],max:[31,-25,31]};
try{
  await ready(()=>request('poll',{}),360);
  for(const line of [votive?'forceload add -32 -64 127 127':large?'forceload add -32 -64 111 111':'forceload add 0 0 31 31','gamerule randomTickSpeed 0','gamerule doMobSpawning false','gamerule doDaylightCycle false','gamerule doWeatherCycle false','weather clear','time set 2000','setworldspawn 16 -60 16'])send(line);
  await wait(2500);
  if(!large){
    send('fill 0 -61 0 31 -58 31 minecraft:dirt');
    send('fill 0 -57 0 31 -57 31 minecraft:grass_block');
    plantBirches(send);
  }
  await wait(2000);
  const baseline=await request('scan',box);
  if(!large)assert(baseline.blocks.some(b=>b[3].startsWith('minecraft:birch_leaves')));
  console.log('STUDIO_READY',stamp);
  const single=!process.argv.includes('--listen');
  while(!signal.aborted){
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
}finally{await close()}
