import test from 'node:test';
import assert from 'node:assert/strict';
import {planDistrict} from './district.mjs';
import {designForSite} from './architect.mjs';

const flat=()=>({dimension:'minecraft:overworld',min:[-16,62,0],max:[15,88,31],
  blocks:Array.from({length:1024},(_,i)=>[i%32-16,62,i>>5,'minecraft:grass_block'])});
const shed={name:'棚',copies:4,ops:[['box','oak_planks',0,0,0,6,0,6],['box','oak_log',0,1,0,0,3,0],['box','spruce_planks',0,4,0,6,4,6]]};
const district={lots:[shed],road:'bricks',brush:{spacing:4,ops:[['box','stone',0,0,0,0,1,0],['box','sea_lantern',0,2,0,0,2,0]]}};

test('Four separate copies, connected street, and protected roadside stamps',()=>{
  const scan=flat();
  scan.protectedBoxes=[{min:[-2,62,2],max:[1,69,18]}];
  const {changes,summary}=planDistrict(scan,district);
  assert.equal(summary.plots.length,4);
  assert.equal(new Set(changes.map(c=>c.slice(0,3).join())).size,changes.length);
  assert(summary.stamped>0);
  assert(!changes.some(([x,,z])=>x>=-2&&x<=1&&z>=2&&z<=18));
  const road=new Set(changes.filter(c=>c[4]==='minecraft:bricks').map(([x,,z])=>x+','+z));
  assert.equal(road.size,summary.roadCells);
  const queue=[[...road][0]],visited=new Set(queue);
  for(const k of queue){
    const [x,z]=k.split(',').map(Number);
    for(const next of [[x-1,z],[x+1,z],[x,z-1],[x,z+1]].map(p=>p.join())){
      if(road.has(next)&&!visited.has(next)){visited.add(next);queue.push(next)}
    }
  }
  assert.equal(visited.size,road.size);
  for(const {origin:[x,,z]} of summary.plots)assert(road.has((x+3)+','+(z-1)));
});

test('Never lay road through a forbidden strip or silently skip a requested house',()=>{
  const scan=flat();
  scan.protectedBoxes=[{min:[0,62,0],max:[0,75,31]}];
  assert.throws(()=>planDistrict(scan,district),/隔断/);
  assert.throws(()=>planDistrict(flat(),{lots:[{...shed,copies:17}]}),/16/);
  assert.throws(()=>planDistrict(flat(),{...district,road:'lava'}),/材料/);
});

test('Model can choose site-aware district and bridge strategies',async()=>{
  const site=flat();
  const response=async spec=>designForSite(site,'按地形设计',{generate:async()=>JSON.stringify(spec)});
  assert.deepEqual((await response({district})).design.district,district);
  for(const row of site.blocks)if(Math.abs(row[0])<5)row[3]='minecraft:water';
  const bridge={width:5,style:'wood'};
  assert.deepEqual((await response({bridge})).design.bridge,bridge);
});
