import {randomUUID} from 'node:crypto';
import {readFile,writeFile,rename} from 'node:fs/promises';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {Resvg} from '@resvg/resvg-js';
import {flight} from './flight.mjs';
import {SimWorld} from './simulator.mjs';

export async function camera(dir,action,pose={},timeout=55000){
  const id=Date.now();
  const file=join(dir,'request.json');
  await writeFile(file+'.tmp',JSON.stringify({...pose,action,id}));
  // On Windows the renderer can briefly hold the mailbox open while polling it.
  for(let attempt=0;;attempt++){
    try{await rename(file+'.tmp',file);break}
    catch(e){
      if(!['EPERM','EBUSY','EACCES'].includes(e.code)||attempt>=20)throw e;
      await wait(30+attempt*5);
    }
  }
  const end=Date.now()+timeout;
  while(Date.now()<end){
    await wait(200);
    let result;
    try{result=JSON.parse(await readFile(join(dir,'response.json'),'utf8'))}
    catch(e){if(['ENOENT','EPERM','EBUSY','EACCES'].includes(e.code))continue;throw e}
    if(result.id!==id)continue;
    if(!result.ok)throw Error('Minecraft camera: '+result.error);
    if(action!=='shot')return result;
    const tick=(result.dayTime%24000+24000)%24000;
    if(!Number.isFinite(tick)||(tick>=13000&&tick<23000)!==pose.night||
        ['x','y','z','yaw','pitch'].some(k=>!Number.isFinite(result[k])||Math.abs(pose[k]-result[k])>0.21))
      throw Error('相机位置、角度或时刻未同步');
    const png=await readFile(join(dir,id+'.png'));
    if(png.length<5000||png.toString('ascii',1,4)!=='PNG')throw Error('无效或空白客户端截图');
    return {png,metadata:{...result,label:pose.label}};
  }
  throw Error('等待客户端超时 '+action);
}

export function contactSheet(frames){
  if(frames.length!==4)throw Error('需要四张截图');
  const w=frames[0].png.readUInt32BE(16),h=frames[0].png.readUInt32BE(20);
  if(w<320||h<180||w>4096||h>2160)throw Error('相机分辨率不支持');
  const svg='<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="'+(2*w+4)+'" height="'+(2*h+4)+'">'+
    frames.map(({png},i)=>'<image x="'+(i%2*(w+4))+'" y="'+(i>1?h+4:0)+'" width="'+w+'" height="'+h+'" xlink:href="data:image/png;base64,'+png.toString('base64')+'"/>').join('')+'</svg>';
  return new Resvg(svg,{font:{loadSystemFonts:false}}).render().asPng();
}

export async function temporaryBuild({scan,trial,call,terrain},take){
  const {dimension,min,max}=scan;
  const box={dimension,min,max};
  const baseline=new SimWorld(scan);
  const expected=baseline.branch().apply(trial.changes);
  const check=async world=>{
    const fresh=await call('scan',box);
    if(!world.verify(fresh.blocks).verified||JSON.stringify(fresh.protectedBoxes??[])!==JSON.stringify(scan.protectedBoxes??[]))
      throw Error('临时场景与预期快照不一致，停止取景');
  };
  await check(baseline);
  const id=randomUUID();
  const receipt=await call('build',{...box,terrain,id,changes:trial.changes});
  try{
    if(receipt.id!==id||receipt.count!==trial.changes.length)throw Error('临时施工回执异常');
    await check(expected);
    return await take();
  }finally{
    await call('undo',{id});
    await check(baseline);
  }
}

export function captureStudio({dir,send,request,terrain,route=flight}){
  let previous;
  return async(scan,trial)=>{
    const poses=route(scan,trial);
    return temporaryBuild({scan,trial,call:request,terrain},async()=>{
      const frames=[];
      for(const pose of poses){
        if(!['x','y','z','yaw','pitch'].every(k=>Number.isFinite(pose[k])))throw Error('非法机位');
        send('time set '+(pose.night?18000:2000));
        const steps=previous?12:1;
        for(let i=1;i<=steps;i++){
          const coords=['x','y','z','yaw','pitch'].map(k=>previous?previous[k]+(pose[k]-previous[k])*i/steps:pose[k]);
          send('tp AxCamera '+coords.map(x=>x.toFixed(4)).join(' '));
          if(i<steps)await wait(75);
        }
        previous=pose;
        const frame=await camera(dir,'shot',pose);
        if(frames.some(f=>f.png.equals(frame.png)))throw Error('不同机位返回重复画面');
        frames.push(frame);
        console.log('FRAME',JSON.stringify(frame.metadata));
      }
      trial.frames=frames;
      return contactSheet(frames);
    });
  };
}
