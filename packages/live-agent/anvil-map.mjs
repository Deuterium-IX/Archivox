// Read a flushed, local Java 1.21 Anvil snapshot. No changes to the save.
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
const require=createRequire(new URL('../schematic/package.json',import.meta.url));
const {read}=await import(pathToFileURL(require.resolve('nbtify')).href);
import {readFile,writeFile} from 'node:fs/promises';
import {inflateSync} from 'node:zlib';
import {join} from 'node:path';
import {Resvg} from '@resvg/resvg-js';

export async function terrain(folder,x0,z0,size,visit){
  const files=new Map(),columns=[],obstructions=[];
  if(size<1||size>512)throw Error("Invalid survey extent");
  const min=[x0,-64,z0],max=[x0+size-1,319,z0+size-1];
  const flora=/leaves|log$|_wood$|mushroom|azalea|flower|vine$|_grass$|fern$|snow$|bush$|petals|poppy|orchid|dandelion|lily|tulip|cornflower|sugar_cane|lilac|peony|allium|daisy|stem$/;
  for(let cz=z0>>4;cz<=(max[2]>>4);cz++)for(let cx=x0>>4;cx<=(max[0]>>4);cx++){
    const path=join(folder,'r.'+(cx>>5)+'.'+(cz>>5)+'.mca');
    if(!files.has(path))files.set(path,await readFile(path));
    const file=files.get(path),offset=4*((cx&31)+32*(cz&31));
    const p=file.readUIntBE(offset,3)*4096;
    if(!p||file[p+4]!==2)throw Error('Missing chunk '+cx+','+cz);
    const data=inflateSync(file.subarray(p+5,p+4+file.readUInt32BE(p)));
    const chunk=(await read(data,{endian:'big',compression:null,bedrockLevel:false})).data;
    const tops=new Array(256),canopy=new Array(256);
    for(const sec of chunk.sections.sort((a,b)=>Number(b.Y)-Number(a.Y))){
      const state=sec.block_states;
      if(!state)continue;
      const palette=state.palette.map(s=>s.Name);
      if(palette.length===1&&palette[0].endsWith(':air'))continue;
      const bits=Math.max(4,Math.ceil(Math.log2(palette.length))),count=Math.floor(64/bits),mask=(1n<<BigInt(bits))-1n;
      if(visit&&Number(sec.Y)<3)break;
      for(let i=0;i<256;i++){
        if(tops[i]&&!visit)continue;
        const x=cx*16+(i&15),z=cz*16+(i>>4);
        if(x<x0||x>max[0]||z<z0||z>max[2]){tops[i]=true;continue}
        for(let y=15;y>=0;y--){
          const n=y*256+i;
          const idx=state.data?Number((BigInt(state.data[Math.floor(n/count)])>>BigInt((n%count)*bits))&mask):0;
          const name=palette[idx];
          if(!name||/(:|_)air$/.test(name))continue;
          const row=[x,Number(sec.Y)*16+y,z,name];
          visit?.(row,state.palette[idx].Properties);
          if(tops[i])continue;
          if(flora.test(name)){canopy[i]??=row;continue}
          tops[i]=row;columns.push(row);if(canopy[i])obstructions.push(canopy[i]);if(!visit)break;
        }
      }
      if(!visit&&tops.filter(Boolean).length===256)break;
    }
  }
  if(columns.length!==size*size)throw Error('Missing surface '+columns.length);
  return {min,max,columns,obstructions};
}
export async function draw(site,path){
  const {min,max,columns,obstructions}=site;
  const w=max[0]-min[0]+1;
  const colors=['#68a865','#a1bc68','#c8cc81','#beae75','#ae895f','#987860','#978c82','#d4d7d5','#fafafa'];
  const canopy=new Set(obstructions.filter(r=>/leaves|log/.test(r[3])).map(([x,,z])=>x+','+z));
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+w*3+'" height="'+w*3+'" viewBox="0 0 '+w+' '+w+'">'+columns.map(([x,y,z,s])=>{
    const c=/water|ice$/.test(s)?'#24649a':canopy.has(x+','+z)?'#1f583e':colors[Math.max(0,Math.min(8,Math.floor((y-62)/9)))];
    return '<rect x="'+(x-min[0])+'" y="'+(z-min[2])+'" width="1" height="1" fill="'+c+'"/>';
  }).join('')+'</svg>';
  await writeFile(path,new Resvg(svg).render().asPng());
}
if(import.meta.main){
  const map=await terrain('../dx-alpine/alpine-lake/region',-224,-192,256);
  await writeFile('../alpine/raw.json',JSON.stringify(map));
  const ys=map.columns.map(r=>r[1]);
  console.log('terrain',Math.min(...ys),Math.max(...ys),map.columns.filter(r=>r[3].includes('water')).length,map.obstructions.length);
  await draw(map,'../alpine/map.png');
}
