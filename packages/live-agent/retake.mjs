import {camera} from './camera.mjs';
import {flight} from './vienna-run.mjs';
import {readFile,writeFile} from 'node:fs/promises';
import {setTimeout as wait} from 'node:timers/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';

export async function photograph({request,send,dir,box,input,gallery='../gallery-v2'}){
  const site=JSON.parse(await readFile(join(gallery,'site.json')));
  const receipt=JSON.parse(await readFile(join(gallery,'receipt.json')));
  assert.deepEqual((await request('scan',box)).blocks,site.blocks);
  if(!input.survey){
    await camera(dir,'connect',{},300000);
    send('gamemode spectator AxCamera');
    await wait(1500);
  }
  const poses=input.survey?(await import('./survey.mjs')).survey(site):[...flight(receipt),...flight(receipt,true)];
  const shots=[];
  for(const [i,p] of poses.entries()){
    const name=input.survey?'survey-'+i:['facade','nave','dusk','rose-night','altar','rose','buttresses'][i];
    send('time set '+(p.night?18000:2000));
    send('tp AxCamera '+[p.x,p.y,p.z,p.yaw,p.pitch].join(' '));
    await wait(1250);
    const frame=await camera(dir,'shot',p);
    await writeFile(join(gallery,name+'.png'),frame.png);
    shots.push({name,...frame.metadata});
    console.log('RETAKE',name,p.label);
  }
  await writeFile(join(gallery,input.survey?'survey.json':'photos.json'),JSON.stringify(shots,null,2));
}
