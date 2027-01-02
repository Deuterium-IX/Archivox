import {terrain} from './anvil-map.mjs';
import {writeFile,readFile} from 'node:fs/promises';
const folder='../alpine/';
const {blocks}=JSON.parse(await readFile(folder+'plan.json','utf8'));
const natural=JSON.parse(await readFile(folder+'natural.json','utf8'));
const key=([x,y,z])=>[x,y,z].join();
const cells=new Set(blocks.map(key));
const headroom=new Set();
for(const [x,y,z,s] of blocks){
  if(!/planks|bricks|paving|wool|stone|tile|table|bench|chair/.test(s))continue;
  for(let t=1;t<=3;t++)headroom.add([x,y+t,z].join());
}
const cut=new Map(),conflicts=new Map();
await terrain('../dx-alpine/lake-pristine/region',-224,-192,256,b=>{
  const k=key(b),s=b[3];
  if(!cells.has(k)&&!headroom.has(k))return;
  if(/^(?:wilderflowers:(?:[a-z]+_wildflowers|clovers)|kaleidoscope_tavern:wild_grapevine|minecraft:(?:sugar_cane|allium)|patisserie_delights:(?:lemon|blueberry)_bush|veggiesdelight:mature_dandelion)$/.test(s))cut.set(k,b);
  else if(/^(?:minecraft|fruitsdelight|yeastnfeast):(?:[a-z0-9_]+_(?:leaves|log|grass|bush|tulip)|fern|large_fern|dandelion|poppy|azure_bluet|lilac|oxeye_daisy|cornflower|peony|sunflower|snow|pink_petals)$/.test(s))cut.set(k,b);
  else if(cells.has(k))conflicts.set(k,b);
});
await writeFile(folder+'prune.json',JSON.stringify([...cut.values()]));
const filtered=natural.filter(b=>!cut.has(key(b)));
const additions=blocks.filter(b=>!conflicts.has(key(b)));
await writeFile(folder+'conflicts.json',JSON.stringify([...conflicts.values()]));
console.log('trim',cut.size,'remaining conflicts',conflicts.size,[...new Set([...conflicts.values()].map(b=>b[3]))]);
await writeFile(folder+'scene.json',JSON.stringify({origin:[0,0,0],min:[-224,-64,-192],max:[31,319,63],blocks:filtered.concat(additions)}));
