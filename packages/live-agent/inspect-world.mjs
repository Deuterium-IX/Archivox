import {reference,withReference} from './reference.mjs';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {createWorker} from './wishes.mjs';
import {camera,captureStudio} from './camera.mjs';
import {simulateCandidate} from './trials.mjs';

export async function inspectWorld({request,send,box,baseline,dir,input}){
  await camera(dir,'connect',{},300000);
  const player=await request('player',{player:'AxCamera'});
  assert.equal(player.dimension,box.dimension);
  send('gamemode spectator AxCamera');
  send('weather clear');
  send('time set 2000');
  await wait(1400);
  const restored=async()=>assert.deepEqual((await request('scan',box)).blocks,baseline.blocks);
  await restored();
  const capture=captureStudio({dir,send,request,terrain:true});
  if(input.probe){
    const scan={...baseline,...box};
    const draft={title:'玻璃试拍',habitable:true,sculpt:{mode:'raise',radius:9,amount:2},ops:[
      ['shell','oak_planks',0,0,0,8,5,8],['box','glass',0,2,1,0,4,7],['box','glass',8,2,1,8,4,7],
      ['box','glass',1,2,8,7,4,8],['box','air',4,1,0,4,2,0],['box','glowstone',3,5,3,5,5,5]
    ]};
    const trial=simulateCandidate(scan,'茶室',draft,{terrain:true});
    const sheet=await capture(scan,trial);
    await writeFile(join(dir,'probe.png'),sheet);
    await restored();
    console.log('PROBE_PASS');
    return;
  }
  const wish=input.wish||(process.env.ARCHIVOX_REFERENCE?'以参考图为准，在中心平缓抬高一格，保持主体朝向和比例，建筑宽深不超过24格。使用raise和ops。':'地块中央抬高两格缓坡，坡顶设计一座日式茶室。使用raise和ops，宽深9到11格，北门、双层屋檐、大面积透明无色glass玻璃窗，确保室内净高至少4格、原木柱、夜间照明和小茶桌，留出通行空间。');
  if(typeof wish!=='string'||/[\r\n\0]/.test(wish)||wish.length>256)throw Error('愿望须为单行短文本');
  const image=await reference(process.env.ARCHIVOX_REFERENCE);
  const model=withReference(image);
  const worker=createWorker({capture,generate:model,review:model});
  async function run(action){
    for(let i=0;i<60;i++){
      await wait(250);
      const task=await request('poll',{});
      if(!task.job)continue;
      assert.equal(task.player,'console');
      assert.equal(task.action,action);
      if(action==='plan'){
        assert(task.terrain&&task.auto);
        assert.equal(task.wish,wish);
      }
      return await worker(task);
    }
    throw Error('No studio command '+action);
  }
  send('wish terrain auto '+wish);
  const p=await run('plan');
  console.log('CAMERA_PLAN',p.id,p.reportPath,p.title,p.score);
  assert.equal(p.rounds,2);
  assert(p.trials.every(t=>t.photos.length===4&&t.native.verified&&t.native.undone));
  for(const round of [1,2])assert(p.trials.some(t=>t.visual.round===round&&t.localEdits>0&&t.localEdits<=96));
  if(!input.wish&&!process.env.ARCHIVOX_REFERENCE)assert(p.trials[0].photos.filter(p=>p.label.includes('室内')).length===2);
  await restored();
  const built=await run('build');
  try{
    assert.equal(built.id,p.id);
    assert.equal(built.count,p.count);
    assert(built.verified);
    console.log('CAMERA_BUILD',JSON.stringify(built));
    if(input.keep){
      send('time set 2000');
      const pose=p.trials[0].photos[0];
      send('tp AxCamera '+[pose.x,pose.y,pose.z,pose.yaw,pose.pitch].join(' '));
      console.log('已保留测试建筑，可用旁观者模式查看');
      return;
    }
  }finally{
    if(!input.keep||!built.verified||built.id!==p.id||built.count!==p.count){
      send('wish undo');
      assert.equal((await run('undo')).count,p.count);
    }
  }
  await restored();
  console.log('CAMERA_PASS',p.id,p.trials.length*4,'frames, verified, restored');
}
