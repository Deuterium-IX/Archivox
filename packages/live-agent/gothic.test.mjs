import test from 'node:test';
import assert from 'node:assert/strict';
import {cathedral} from './gothic.mjs';
import {assess} from './simulator.mjs';

const vienna={stone:'smooth_quartz',trim:'quartz_block',roof:'deepslate_tiles',wood:'dark_oak',
  glass:'blue',style:'rayonnant',spire:'openwork',spireHeight:70,roseRadius:5,bays:7,aisleWidth:5};

test('Gothic campus: triple portal, long sightline, accessible chancel and supported architecture',()=>{
  const {blocks}=cathedral(vienna);
  const m=new Map(blocks.map(([x,y,z,s])=>[[x,y,z].join(),s]));
  assert.equal(blocks.length,m.size);
  assert(blocks.length>15000&&blocks.length<=32768);
  for(const [x,y,z,s] of blocks){
    assert(x>=0&&x<=50&&y>=0&&y<=70&&z>=0&&z<=74);
    assert(s.startsWith('minecraft:'));
    if(s.startsWith('minecraft:lantern['))assert(m.has([x,y-1,z].join()));
  }
  for(const x of [13,25,37]){
    for(let z=7;z<=17;z++)for(const y of [1,2])assert(!m.has([x,y,z].join()));
  }
  for(const x of [13,37])assert.equal(m.get([x,70,13].join()),'minecraft:gold_block');
  for(let z=0;z<=57;z++){
    const h=z>=55?1:0;
    assert(m.has([25,h,z].join()));
    for(const y of [h+1,h+2])assert(!m.has([25,y,z].join()));
  }
  const scan={dimension:'minecraft:overworld',min:[-1,-1,-1],max:[51,72,75],
    blocks:Array.from({length:53*77},(_,i)=>[i%53-1,-1,Math.floor(i/53)-1,'minecraft:grass_block'])};
  const summary={type:'blueprint',habitable:true,size:[51,71,75],origin:[0,0,0]};
  const result=assess(scan,blocks.map(([x,y,z,s])=>[x,y,z,'minecraft:air',s]),summary,{repair:false});
  assert.equal(result.metrics.floating,0);
  assert.equal(result.metrics.reachableEntrances,1);
  assert(result.metrics.reachableRatio>.98);
});

test('Alternative cathedral materials and bay widths preserve deterministic budget and connectedness',()=>{
  for(const [bays,aisleWidth,style] of [[5,7,'early'],[6,6,'rayonnant'],[7,5,'flamboyant']]){
    const spec={bays,aisleWidth,style,stone:'smooth_sandstone',spire:'slate',wood:'spruce',spireHeight:60,
      glass:'purple',roof:'dark_oak_planks',roseRadius:7};
    const {blocks}=cathedral(spec);
    assert.deepEqual(cathedral(spec).blocks,blocks);
    assert(blocks.length<=32768);
    assert.equal(Math.max(...blocks.map(row=>row[1])),60);
    assert(blocks.some(b=>b[3]==='minecraft:purple_stained_glass'));
    assert(blocks.some(b=>b[3].startsWith('minecraft:spruce_stairs[')));
    const left=new Set(blocks.map(([x,y,z])=>x+64*(z+80*y)));
    const queue=[];
    for(const n of left)if(n<5120){left.delete(n);queue.push(n)}
    for(let i=0;i<queue.length;i++){
      for(const step of [1,-1,64,-64,5120,-5120]){
        const next=queue[i]+step;
        if(left.delete(next))queue.push(next);
      }
    }
    assert.equal(left.size,0);
  }
});

test('Architecture accepts only bounded integer proportions and approved material names',()=>{
  for(const invalid of [{bays:8},{aisleWidth:-1},{roseRadius:5.5},{spireHeight:999},{wood:'water'},
    {roof:'minecraft:air'},{glass:'red\n'},{style:'none'},{stone:'chest'}]){
    assert.throws(()=>cathedral(invalid),/Invalid cathedral/);
  }
});
