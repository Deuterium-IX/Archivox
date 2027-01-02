import {startStudio} from '../../studio-web/server.mjs';
import {setTimeout as wait} from 'node:timers/promises';
import {mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {camera} from './camera.mjs';

// Only invoked by the isolated --votive --listen test session after the axe fixture.
export async function verifyWeb({send,dir}){
  const origin='http://127.0.0.1:18780';
  const server=await startStudio({port:18780});
  const post=async(action,params={})=>{
    const response=await fetch(origin+'/command',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-Archivox':'studio'},body:JSON.stringify({action,...params})});
    const data=await response.json();
    if(!response.ok)throw Error(data.error);
    return data;
  };
  try{
    assert.equal((await post('status')).online,true);
    send('op AxCamera');
    await wait(600);
    const selection=await post('selection',{player:'AxCamera'});
    send('deop AxCamera');
    console.log('WEB_SELECTION',selection);
    assert.deepEqual(selection.min,[4,-61,4]);assert.deepEqual(selection.max,[27,-38,27]);
    const box={dimension:'minecraft:overworld',min:[0,-61,32],max:[13,-40,46]};
    const before=await post('scan',box);
    const plan=await post('plan',{...box,wish:'小型石质路灯，底座5格见方，高度7到10格，用灯柱、暖色光源和石材收边。独立户外装置。'});
    const {id,blocks,sceneBlocks}=plan;
    console.log('WEB_PREVIEW',id,blocks.length);
    assert(blocks.length>0&&sceneBlocks.length>blocks.length);
    assert.deepEqual(await post('scan',box),before);
    const receipt=await post('build',{id});
    try{
      assert(receipt.verified);
      const pose={x:6.5,y:-55,z:27.5,yaw:0,pitch:6,night:true};
      send('time set 18000');send('tp AxCamera 6.5 -55 27.5 0 6');
      await wait(1400);
      await mkdir('../gallery-v2/web',{recursive:true});
      await writeFile('../gallery-v2/web/lamp.png',(await camera(dir,'shot',pose)).png);
    }finally{await post('undo',{id})}
    assert.deepEqual(await post('scan',box),before);
    await writeFile('../gallery-v2/web/result.json',JSON.stringify({selection,box,receipt,restored:true}));
    console.log('WEB_PASS',receipt);
  }finally{send('deop AxCamera');server.close()}
}
