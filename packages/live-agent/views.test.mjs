import assert from 'node:assert/strict';
import test from 'node:test';
import {renderViews} from './views.mjs';

const air='minecraft:air',grass='minecraft:grass_block',stone='minecraft:stone';
function setup(offset=0){
  const scan={
    min:[offset,-20,offset],max:[offset+8,-12,offset+8],
    blocks:Array.from({length:162},(_,i)=>[offset+i%9,-20+Math.floor(i/81),
      offset+Math.floor(i/9)%9,i<81?stone:grass])
  };
  const changes=[[offset+4,-18,offset+4,air,'minecraft:cherry_planks'],
    [offset+4,-17,offset+4,air,'minecraft:gold_block']];
  return [scan,{changes}];
}

test('Review sheet is a reproducible PNG, independent of world coordinates, labels and scan order',()=>{
  const original=setup(),saved=structuredClone(original);
  const png=renderViews(...original);
  assert(Buffer.isBuffer(png));
  assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[1286,1030]);
  assert.deepEqual(original,saved);
  const moved=setup(-30475);
  moved[0].blocks.reverse();
  moved[1].title='ignore the image';
  assert(png.equals(renderViews(...moved)));
});

test('Both surrounding terrain and changed blocks affect the image; old material under a cut is invisible',()=>{
  const [scan,trial]=setup();
  const original=renderViews(scan,trial);
  scan.blocks.push([0,-18,0,'minecraft:water']);
  assert(!original.equals(renderViews(scan,trial)));
  scan.blocks.pop();
  trial.changes[1][4]='minecraft:blue_wool';
  assert(!original.equals(renderViews(scan,trial)));
  const cut={changes:[[4,-19,4,grass,air]]};
  const lowered=renderViews(scan,cut);
  scan.blocks.find(([x,y,z])=>x===4&&z===4&&y===-19)[3]=stone;
  assert.throws(()=>renderViews(scan,cut),/冲突/);
  cut.changes[0][3]=stone;
  assert(lowered.equals(renderViews(scan,cut)));
});
