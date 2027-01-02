// Generated terrain fixture outside the church, on the dedicated empty studio plot.
import {plan} from './planner.mjs';
import {camera} from './camera.mjs';
import {randomUUID} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';
import {writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

export async function shore({request,send,dir}){
  const box={dimension:'minecraft:overworld',min:[96,-61,8],max:[127,-29,39]};
  const before=await request('scan',box);
  assert(before.blocks.length===1024&&before.blocks.every(([,y,,s])=>y===-61&&s.startsWith('minecraft:grass_block')));
  assert(!before.protectedBoxes?.length);
  // The pond is recessed, bounded by the grass rim on all four sides.
  send('fill 96 -60 8 127 -60 39 minecraft:grass_block');
  send('fill 118 -60 9 126 -60 38 minecraft:water');
  for(let i=0;i<8;i++)send('fill 96 '+(-59+i)+' 8 '+(104-i)+' '+(-59+i)+' 39 minecraft:grass_block');
  await wait(1400);
  const scan={...box,...await request('scan',box)};
  const {summary,changes}=plan(scan,'依山傍水，正门面向河流的小木屋');
  console.log('SLOPE',summary);
  assert.equal(summary.landscape.facing,'east');
  await request('validate',{...box,changes});
  const id=randomUUID();
  const receipt=await request('build',{...box,id,changes});
  try{
    const snapshot=await request('scan',box);
    const index=new Map(snapshot.blocks.map(([x,y,z,s])=>[[x,y,z].join(),s]));
    const [ex,ey,ez]=summary.landscape.entry;
    assert(!index.has([ex,ey+1,ez].join())&&!index.has([ex,ey+2,ez].join()));
    assert(changes.every(([x,y,z,,s])=>index.get([x,y,z].join())?.split('[')[0]===s.split('[')[0]));
    send('time set 2000');
    const [x,y,z]=summary.landscape.entry;
    const pose={x:x+14.5,y:y+8,z:z-7.5,yaw:65,pitch:22,night:false};
    send('tp AxCamera '+[pose.x,pose.y,pose.z,pose.yaw,pose.pitch].join(' '));
    await wait(1500);
    await writeFile('../gallery-v2/shore.png',(await camera(dir,'shot',pose)).png);
    await writeFile('../gallery-v2/shore.json',JSON.stringify({summary,receipt},null,2));
  }finally{await request('undo',{id})}
  assert.deepEqual((await request('scan',box)).blocks,scan.blocks);
  send('fill 96 -60 8 127 -52 39 minecraft:air');
  await wait(1000);
  assert.deepEqual(await request('scan',box),before);
  console.log('SLOPE_PASS');
}
