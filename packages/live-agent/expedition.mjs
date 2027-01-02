import {join} from 'node:path';
import {readFile,writeFile} from 'node:fs/promises';
import {setTimeout as wait} from 'node:timers/promises';
import {camera} from './camera.mjs';
export async function dispatch(ctx){
  const {task,request,send,dir,out}=ctx;
  const load=async name=>JSON.parse(await readFile(join(out,name+'.json'),'utf8'));
  const save=(name,data)=>writeFile(join(out,name+'.json'),JSON.stringify(data));
  if(task.verifyImport){
    // Fixed real-world read fixture. It never calls the WorldEdit session or changes player permissions.
    const {follower}=await import('../../studio-web/follow.mjs');
    const box={dimension:'minecraft:overworld',min:[-159,61,-81],max:[-126,88,-65]};
    const feed=follower({dir:join(out,'import-check'),call:(route,args)=>
      route==='selection'?box:request(route,args)});
    await feed.tick();await feed.tick();
    const result=feed.get('source');
    if(!result?.blocks.length)throw Error(feed.status().message);
    console.log('ALPINE_IMPORT',result.blocks.length);
    return;
  }
  if(task.viewer){
    const key=Symbol.for('archivox.alpine.viewer');
    const previous=globalThis[key];
    if(previous){
      previous.closeAllConnections();
      await new Promise(done=>previous.close(done));
      delete globalThis[key];
    }
    if(task.viewer==='start'){
      const {startStudio}=await import('../../studio-web/server.mjs?t='+Date.now());
      globalThis[key]=(await startStudio()).unref();
    }
    return;
  }
  if(task.save){send('save-all flush');return}
  if(task.flush){
    const box={dimension:'minecraft:overworld',min:[-224,62,-192],max:[31,62,-65]};
    for(let i=0;i<180;i++){
      try{
        await request('scan',box);
        await request('scan',{...box,min:[-224,62,-64],max:[31,62,63]});
        send('save-all flush');
        return;
      }catch(e){if(!i||i%10===0)console.log('LOADING',e.message);await wait(1800)}
    }
    throw Error('terrain generation timeout');
  }
  if(task.photos){
    await camera(dir,'connect',{},300000);
    send('gamemode spectator AxCamera');
    send('weather clear');
    const poses=await load('angles');
    for(const [i,p] of poses.entries()){
      if(task.ids&&!task.ids.includes(i))continue;
      const args=['x','y','z','yaw','pitch'].map(k=>Number(p[k]));
      if(!args.every(Number.isFinite))throw Error('invalid pose');
      send('time set '+(p.time??(p.night?18000:2200)));
      send('tp AxCamera '+args.join(' '));
      await wait(i===0?4500:1700);
      let f;
      for(let retry=0;retry<4&&!f;retry++){
        try{f=await camera(dir,'shot',p)}
        catch(e){if(retry===3||!e.message.includes('AccessDenied'))throw e;await wait(800)}
      }
      const name=(task.before?'before':'after')+'-'+i;
      await writeFile(join(out,name+'.png'),f.png);await save(name,f.metadata);
      console.log('SHOT',name,p.label);
    }
    return;
  }
  const {execute}=await import('./campaign.mjs?v='+Date.now());
  await execute({...ctx,load,save});
}
