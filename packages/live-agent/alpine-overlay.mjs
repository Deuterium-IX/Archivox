import {readFile,writeFile} from 'node:fs/promises';
import {alpineRoads} from './alpine-roads.mjs';
const dir='../alpine/';
const load=async name=>JSON.parse(await readFile(dir+name+'.json','utf8'));
const save=(name,obj)=>writeFile(dir+name+'.json',JSON.stringify(obj));
const plan=await load('plan'),built=await load('built'),natural=await load('natural'),prune=await load('prune');
const {blocks,...report}=alpineRoads({plan,built,natural,prune});
const key=b=>b.slice(0,3).join();
const cut=new Set(prune.map(key));
const base=natural.filter(b=>!cut.has(key(b)));
const {min,max}=await load('raw');
function merged(rows){
  const cells=new Map(base.map(b=>[key(b),b]));
  for(const row of rows)cells.set(key(row),row);
  return {origin:[0,0,0],min,max,blocks:[...cells.values()]};
}
await save('scene-built',merged(built.blocks));
await save('roads-scene',merged(blocks));
await save('roads',report);
