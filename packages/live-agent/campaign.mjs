import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {detailState} from './block-states.mjs';
import {encodeTrials} from './trials.mjs';

const dimension='minecraft:overworld';
export async function execute(ctx){
  const {request,send,out,task,save,load}=ctx;
  const site=await load('site');
  if(task.moveWildlife){
    // Move living mobs only in the dedicated castle footprint. No entity deletion.
    send('execute as @e[type=!minecraft:player,x=-177,y=61,z=-158,dx=186,dy=125,dz=163] if data entity @s Health run spreadplayers -210 -10 1 10 false @s');
    await wait(1800);
    return;
  }
  if(task.prune){
    // Isolated natural test save only. Remove exact intersections, never bulk-clear land.
    const cells=await load('prune');
    const snapshot=await load('surface');
    const valid=/^(?:(?:minecraft|fruitsdelight|yeastnfeast):(?:[a-z0-9_]+_(?:leaves|log|grass|bush|tulip)|fern|large_fern|dandelion|poppy|azure_bluet|lilac|oxeye_daisy|cornflower|peony|sunflower|snow|pink_petals)|wilderflowers:(?:[a-z]+_wildflowers|clovers)|kaleidoscope_tavern:wild_grapevine|minecraft:(?:sugar_cane|allium)|patisserie_delights:(?:lemon|blueberry)_bush|veggiesdelight:mature_dandelion)$/;
    assert(snapshot.columns.length===50176&&cells.length<8000);
    for(const [x,y,z,s] of cells){
      assert([x,y,z].every(Number.isInteger)&&x>=-192&&x<=31&&z>=-192&&z<=31&&y>60&&y<225&&valid.test(s));
    }
    for(const [i,[x,y,z,s]] of cells.entries()){
      send('fill '+[x,y,z,x,y,z].join(' ')+' minecraft:air replace '+s);
      if(i%80===0)await wait(100);
    }
    await wait(1500);
    send('save-all flush');
    console.log('PASS selective pruning',cells.length);
    return;
  }
  if(task.check){
    for(let i=0;i<100;i++){
      try{await request('scan',{dimension,min:[-192,62,-192],max:[31,62,-81]});
          await request('scan',{dimension,min:[-192,62,-80],max:[31,62,31]});break}
      catch(e){if(i===99)throw e;await wait(1500)}
    }
    const base={dimension,min:[-144,211,-144],max:[-130,215,-142]};
    const original=await request('scan',base);
    assert.equal(original.blocks.length,0);
    const states=['another_furniture:spruce_chair[facing=north]','another_furniture:dark_oak_table[facing=east]','another_furniture:oak_bench[facing=south]','framedblocks:framed_slope[camo=deepslate_tiles,facing=east,half=bottom]','framedblocks:framed_panel[camo=stone_bricks,facing=east]'];
    const changes=states.flatMap((s,i)=>[[-144+i*3,211,-144,'minecraft:air','minecraft:stone'],[-144+i*3,212,-144,'minecraft:air',detailState(s)]]);
    console.log('MATERIAL',changes);
    const audit=await request('simulate',encodeTrials({...base,...original},[{changes}]));
    assert(audit.trials[0].verified&&audit.trials[0].undone);
    await request('validate',{...base,changes});
    const id=randomUUID();
    await request('build',{...base,id,changes});
    try{
      await wait(1000);
      const read=await request('scan',base);
      console.log('MATERIAL_READ',read.blocks);
      for(const [x,y,z,,s] of changes)assert(read.blocks.some(p=>p[0]===x&&p[1]===y&&p[2]===z&&p[3]===s),s);
    }finally{await request('undo',{id})}
    assert.deepEqual(await request('scan',base),original);
    await save('mod-check',{states,audit,undone:true});
    console.log('PASS furniture + camouflage');
    const columns=[],obstructions=[];
    for(const z of [-192,-80]){
      const snap=await request('surface',{dimension,min:[-192,-64,z],max:[31,319,z+111]});
      columns.push(...snap.blocks);obstructions.push(...snap.obstructions);
    }
    console.log('SURFACE',columns.length,obstructions.length);
    await save('surface',{...site,columns,obstructions});
    return;
  }
  const {runMega}=await import('./mega.mjs?v='+Date.now());
  const {blocks}=await load('plan');
  const action=task.action||'simulate';
  const result=await runMega({blocks,request,dir:join(out,'job'),action,limit:task.limit,region:task.region,
    progress:e=>console.log('PROGRESS',e.action,e.index+1,'/',e.batches,e.count,e.skipped,e.mismatches)});
  await save(action,result);
  console.log('PROJECT',action,JSON.stringify({...result,receipts:result.receipts.length}).slice(0,850));
  if(action==='build')send('save-all flush');
}
