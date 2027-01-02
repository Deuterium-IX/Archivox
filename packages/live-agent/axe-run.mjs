// Run only in the fresh studio flat world. The camera sends real vanilla interaction packets.
import {camera} from './camera.mjs';
import {createWorker} from './wishes.mjs';
import {setTimeout as wait} from 'node:timers/promises';
import {writeFile,mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
export async function inspectWorld({request,send,dir,input,box}){
  if(input.shore)return (await import('./shore-run.mjs')).shore({request,send,dir});
  if(input.photos)return (await import('./retake.mjs')).photograph({request,send,dir,box,input});
  if(input.web)return (await import('./web-smoke.mjs')).verifyWeb({send,dir});
  const player='AxCamera',act=a=>camera(dir,a,{},180000);
  const out='../gallery-v2/axe';
  await mkdir(out,{recursive:true});
  console.log('PALETTE',await request('palette',{}));
  await act('connect');
  send('op AxCamera');
  try{
    send('gamemode creative AxCamera');
    send('item replace entity AxCamera weapon.mainhand with minecraft:wooden_axe');
    send('tp AxCamera 4.5 -60 4.5 0 90');
    await wait(1500);
    await act('axe1');
    await wait(600);
    send('setblock 27 -38 27 minecraft:stone');
    send('tp AxCamera 27.5 -37 27.5 0 90');
    await wait(1200);
    await act('axe2');
    await wait(900);
    const box=await request('selection',{player});
    console.log('AXE_SELECTION',box);
    assert.deepEqual(box.min,[4,-61,4]);assert.deepEqual(box.max,[27,-38,27]);
    send('gamemode spectator AxCamera');
    send('setblock 27 -38 27 air');
    const pose={x:15.5,y:-50,z:1.5,yaw:0,pitch:35,night:false};
    send('tp AxCamera 15.5 -50 1.5 0 35');
    send('time set 2000');
    await wait(1200);
    const before=await request('scan',box);
    const snapshot=async name=>{await wait(1300);await writeFile(out+'/'+name+'.png',(await camera(dir,'shot',pose)).png)};
    const generate=async()=>JSON.stringify({candidates:['stone_bricks','smooth_quartz','bricks'].map((m,i)=>({
      title:'庭院'+i,ops:[['box',m,0,0,0,12,0,12],['box','polished_deepslate',5,0,0,7,0,12],
      ['mirror','x',6,[['repeat',3,0,0,5,[['box','stone_bricks',2,1,1,2,3,1],['box','sea_lantern',2,4,1,2,4,1]]]]]]
    }))});
    const worker=createWorker({call:request,dir:out,generate,review:null});
    async function dispatch(action){
      await act('wish-'+action);
      for(let n=0;n<60;n++){
        await wait(200); const task=await request('poll',{});
        if(!task.job)continue;
        assert.equal(task.action,action);
        if(action==='plan'){assert.deepEqual(task.min,box.min);assert.deepEqual(task.max,box.max)}
        const result=await worker(task);
        console.log('AXE',action,result.id,result.verified);
        return result;
      }
      throw Error('未收到玩家指令 '+action);
    }
    await dispatch('plan');
    await snapshot('preview');
    await act('wish-preview');await wait(700);await act('wish-preview');await wait(700);
    const receipt=await dispatch('build');
    assert(receipt.verified);await snapshot('built');
    await dispatch('undo');
    assert.deepEqual(await request('scan',box),before);
    await writeFile(out+'/result.json',JSON.stringify({box,receipt,undone:true}));
    console.log('AXE_PASS',receipt);
  }finally{
    send('deop AxCamera');
    send('gamemode spectator AxCamera');
    send('setblock 27 -38 27 air');
  }
}
