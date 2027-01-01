import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sculpt} from './sculpt.mjs';

const grass='minecraft:grass_block[snowy=false]',dirt='minecraft:dirt',air='minecraft:air';
function field(size=17,height=()=>7){
  const blocks=[],min=[-9,-64,20],max=[size-10,-44,size+19];
  for(let x=0;x<size;x++)for(let z=0;z<size;z++){
    const top=height(x,z);
    for(let y=0;y<=top;y++)blocks.push([min[0]+x,min[1]+y,min[2]+z,
      y===0?'minecraft:bedrock':y===top?grass:dirt]);
  }
  return {min,max,blocks};
}
function apply(scan,changes){
  const original=new Map(scan.blocks.map(([x,y,z,s])=>[[x,y,z].join(),s]));
  const result=new Map(original);
  const touched=new Set();
  for(const [x,y,z,before,after] of changes){
    const key=[x,y,z].join();
    assert.equal(result.get(key)??air,before);
    assert.notEqual(before,after);
    assert(!touched.has(key));touched.add(key);
    assert(x>scan.min[0]&&x<scan.max[0]&&z>scan.min[2]&&z<scan.max[2]);
    assert(y>=scan.min[1]+2&&y<=scan.max[1]);
    if(after===air)result.delete(key);
    else result.set(key,after);
  }
  const blocks=[...result].map(([key,s])=>[...key.split(',').map(Number),s]);
  return {...scan,blocks};
}

test('Superflat grass, two dirt, bedrock: raise, feather, exact undo and no input changes',()=>{
  const scan=field(32,()=>3),snapshot=JSON.stringify(scan);
  const {changes,summary}=sculpt(scan,{mode:'raise',radius:8,amount:4,feather:1});
  const rows=x=>changes.filter(c=>c[0]===7+x&&c[2]===36);
  assert.equal(rows(0).length,5);
  assert.equal(rows(4).length,3);
  assert(!rows(8).length);
  assert.deepEqual(rows(0)[0],[7,-61,36,grass,dirt]);
  assert.deepEqual(rows(0).at(-1),[7,-57,36,air,grass]);
  const after=apply(scan,changes);
  const restored=apply(after,changes.toReversed().map(([x,y,z,a,b])=>[x,y,z,b,a]));
  assert.deepEqual(restored.blocks,scan.blocks);
  assert.equal(JSON.stringify(scan),snapshot);
  assert.equal(summary.count,summary.replaced+summary.raised);
  assert(sculpt(scan,{mode:'lower',amount:1}).changes.every(c=>c[1]===-61&&c[4]===air));
  assert.throws(()=>sculpt(scan,{mode:'lower',amount:2,radius:1}),/连续土石/);
});
test('Lowering removes from the top down, exposes grass, then stops above shallow rock',()=>{
  const scan=field();
  const {changes,summary}=sculpt(scan,{mode:'lower',amount:3,radius:1});
  assert.deepEqual(changes,[
    [-1,-57,28,grass,air],[-1,-58,28,dirt,air],[-1,-59,28,dirt,air],[-1,-60,28,dirt,grass]
  ]);
  assert.equal(summary.cut,3);
  apply(scan,changes);
  const shallow=sculpt(field(17,()=>4),{mode:'lower',amount:2,radius:1});
  assert.equal(shallow.summary.replaced,0);
  assert.equal(shallow.changes.length,2);
});
test('Level and terrace target is relative to the selection base',()=>{
  const scan=field(17,x=>5+Math.floor(x/3));
  const patch=sculpt(scan,{mode:'flatten',radius:4,feather:0,target:7});
  const after=apply(scan,patch.changes);
  assert(patch.summary.cut>0&&patch.summary.raised>0);
  assert(after.blocks.filter(([x,,z,s])=>z===28&&Math.abs(x+1)<=4&&s===grass).every(b=>b[1]===-57));
  const terrace=sculpt(scan,{mode:'terrace',target:6,step:3,radius:5,feather:0});
  assert(terrace.summary.columns>0);
  const terraced=apply(scan,terrace.changes);
  for(const [x,y,z,s] of terraced.blocks){
    if(z===28&&Math.abs(x+1)<=5&&s===grass)assert((y+64)%3===0);
  }
});
test('Smoothing and WorldSmith-style erosion lower a spike in deterministic passes',()=>{
  const scan=field(17,(x,z)=>x===8&&z===8?10:6);
  const erode={mode:'erode',iterations:2,radius:6};
  const result=sculpt(scan,erode);
  assert.equal(result.summary.cut,2);
  assert.equal(result.summary.raised,2);
  assert.deepEqual(sculpt({...scan,blocks:scan.blocks.toReversed()},erode),result);
  assert(sculpt(scan,{mode:'smooth',radius:6}).summary.cut>0);
});
test('Rejects caves, exposed water, hidden machines, protected boxes and malformed columns',()=>{
  const scan=field();
  const opts={mode:'lower',radius:1,amount:2};
  const replace=(x,y,z,s)=>({...scan,blocks:scan.blocks.map(b=>b[0]===x&&b[1]===y&&b[2]===z?[x,y,z,s]:b)});
  for(const blocked of [
    replace(-1,-58,28,'minecraft:chest'),
    replace(-1,-59,28,'minecraft:bedrock'),
    replace(0,-58,28,'minecraft:water[level=0]'),
    replace(-1,-57,28,'minecraft:grass_block[snowy=true]'),
    replace(-1,-60,28,air),replace(0,-58,28,air),
    {...scan,protectedBoxes:[{min:[-1,-60,28],max:[-1,-58,28]}]}
  ])assert.throws(()=>sculpt(blocked,opts),/连续土石/);
  assert.throws(()=>sculpt({...scan,blocks:scan.blocks.concat([scan.blocks[0]])},opts),/重复/);
});
test('Bounded operation sizes and opt-in empty edits',()=>{
  const site=field();
  const noop=sculpt(site,{mode:'flatten',allowNoop:true});
  assert.deepEqual(noop.changes,[]);
  assert.equal(noop.summary.count,0);
  for(const spec of [{amount:5},{mode:'erase'},{radius:33},{center:[-2,4]},{feather:NaN},{target:-17},{step:0}]){
    assert.throws(()=>sculpt(site,{mode:'raise',...spec}));
  }
  assert.throws(()=>sculpt(field(64),{mode:'raise',radius:32,amount:3,feather:0}),/4096/);
});
