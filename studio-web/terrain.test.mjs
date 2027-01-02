import test from 'node:test';
import assert from 'node:assert/strict';
import {massing} from './terrain.mjs';
const site={max:[4,319,4],columns:Array.from({length:25},(_,n)=>[n%5,n%5===4?72:65,Math.floor(n/5),'minecraft:grass_block'])};
const plan={volumes:[['塔',0,0,3,3,5]],routes:[[[0,4],[4,4]]]};
test('map-derived massing flags steep links and respects ground',()=>{
  const out=massing(site,plan);
  assert.equal(out.steep,1);
  assert.deepEqual(out.issues,[[4,4,66,73]]);
  assert(out.blocks.every(b=>b[1]>65));
  assert.equal(out.blocks.at(-1)[3],'minecraft:red_concrete');
});
test('malformed, oversized or out-of-survey model output fails closed',()=>{
  for(const volumes of [[['bad',1,1,90,3,3]],[['bad',4,4,3,3,3]],[]]){
    assert.throws(()=>massing(site,{...plan,volumes}));
  }
  assert.throws(()=>massing(site,{...plan,routes:[[[1,2],[200,200]]]}));
});
