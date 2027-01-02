import {terrain} from './anvil-map.mjs';
import {readFile,writeFile} from 'node:fs/promises';
const load=async name=>JSON.parse(await readFile('../alpine/'+name+'.json','utf8'));
const index=([x,y,z])=>x+192+224*(z+192+224*(y-48));
const names=['air'],ids=new Map();
async function scan(world){
  const data=new Uint16Array(224*224*272);
  await terrain('../dx-alpine/'+world+'/region',-192,-192,224,(row,p)=>{
    const name=row[3]+(row[3]==='minecraft:water'?(p?.level==='0'?' source':' flow'):'');
    if(!ids.has(name))ids.set(name,names.push(name)-1);
    data[index(row)]=ids.get(name);
  });
  return data;
}
const old=await scan('lake-pristine'),now=await scan('alpine-lake');
const grassChanges={},changed={},original={};
for(let i=0;i<old.length;i++){
  if(!old[i])continue;
  const n=names[old[i]];
  original[n]=(original[n]??0)+1;
  if(n==='minecraft:grass_block'&&old[i]!==now[i]){
    const to=names[now[i]];
    grassChanges[to]=(grassChanges[to]??0)+1;
  }
  if(old[i]!==now[i])changed[n]=(changed[n]??0)+1;
}
const {done}=await load('job/project'),skip=new Set();
for(const batch of done)if(batch.skipped){
  for(const b of await load('job/'+batch.key+'.skipped'))skip.add(index(b));
}
const {blocks}=await load('plan'),built=blocks.filter(b=>!skip.has(index(b)));
const materials={};
for(const b of built){
  const k=b[3].split(':')[0];
  materials[k]=(materials[k]??0)+1;
}
const audit={bounds:[[-192,48,-192],[31,319,31]],original,changed,grassChanges,materials,placed:built.length,skipped:skip.size};
console.log(changed,materials,original['minecraft:water source']);
await writeFile('../alpine/audit.json',JSON.stringify(audit,null,2));
await writeFile('../alpine/built.json',JSON.stringify({blocks:built}));
