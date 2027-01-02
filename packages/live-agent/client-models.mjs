// Shared client model resolver for local selection previews and design guidance.
import {readFile,stat} from 'node:fs/promises';
import {archive} from './client-catalog.mjs';
import {readBlockState,parseBlockState} from '../mod-resources/src/blockstates.ts';
import {resourceIdentifier} from '../mod-resources/src/resource-values.ts';
import {blockPreviewGeometry,readBlockPreview,blockPreviewParticles} from '../mod-resources/src/models.ts';
import {textureHeader} from '../mod-resources/src/png-header.ts';

const MiB=1024*1024;
const types={state:'blockstates',model:'models',texture:'textures'};
const pathFor=(kind,id)=>'assets/'+id.replace(':','/'+types[kind]+'/')+(kind==='texture'?'.png':'.json');
function block(state){
  const id=state.split('[')[0];
  const props=parseBlockState(state)?.properties;
  if(/^framedblocks:framed_(slope|panel|slope_slab|elevated_slope_slab|layered_cube)$/.test(id)&&/^[a-z_]+$/.test(props?.camo))
    return {id:'minecraft:'+props.camo,frame:{...props,panel:id.endsWith('panel'),id}};
  return {id};
}

// Walk from blockstates to models, parents and sprites, including cross-mod references.
// Keep each ZIP directory only for the duration of this resolve, with bounded reads.
async function resources(ids,sources){
  const entries=Object.create(null),seen=new Set(),opened=new Map();
  let files=0,budget=64*MiB;
  let todo=[];
  function add(kind,raw){
    const id=resourceIdentifier(raw);
    if(!id||seen.size>=16384)return;
    const key=kind+'/'+id;
    if(seen.has(key))return;
    seen.add(key);
    const jar=sources.get(key);
    if(jar)todo.push({jar,kind,path:pathFor(kind,id)});
  }
  for(const id of ids)add('state',id);
  for(let level=0;todo.length&&level<27&&budget>0;level++){
    const batch=todo;todo=[];
    for(const {jar,kind,path} of batch){
      if(!opened.has(jar)){
        opened.set(jar,null);
        if(jar.size>512*MiB||files+jar.size>512*MiB)continue;
        try{
          const info=await stat(jar.file);
          if(info.size!==jar.size||info.mtimeMs!==jar.mtime)continue;
          files+=jar.size;
          const zip=archive(await readFile(jar.file)),index=new Map();
          for(const item of zip.entries())if(item.path.startsWith('assets/'))index.set(item.path,item);
          opened.set(jar,{zip,index});
        }catch{continue}
      }
      const src=opened.get(jar),item=src?.index.get(path);
      if(!item||item.size>budget||item.size>(kind==='texture'?MiB/2:2*MiB)||item.packed>2*MiB)continue;
      budget-=item.size;
      try{
        const bytes=src.zip.extract(item);
        if(!bytes)continue;
        if(kind==='texture'){
          if(textureHeader(bytes))entries[path]=bytes;
          continue;
        }
        const obj=JSON.parse(Buffer.from(bytes).toString('utf8'));
        entries[path]=bytes;
        if(kind==='state'){
          const refs=Array.isArray(obj.multipart)?obj.multipart.map(p=>p?.apply):Object.values(obj.variants||{});
          for(const ref of refs)add('model',(Array.isArray(ref)?ref[0]:ref)?.model);
        }else{
          add('model',obj.parent);
          for(const ref of Object.values(obj.textures||{}))add('texture',ref);
          for(const part of obj.elements||[])for(const f of Object.values(part.faces||{}))add('texture',f?.texture);
        }
      }catch{/* Skip only the unreadable resource. */}
    }
  }
  return entries;
}

// FramedBlocks supplies these shapes in Java. As in the offline renderer, deform the
// camouflage model, retaining continuous UVs along the incline and cropping ends.
function faceData(face,frame,texture){
  const positions=[],uv=[];
  const axis=/east|west/.test(frame?.facing)?0:/up|down/.test(frame?.facing)?1:2;
  const edge=Number(/east|south|up/.test(frame?.facing)!==!!frame?.layers);
  const cap=frame?.half==='top'?1:0;
  const moving=frame&&!frame.panel&&!frame.layers&&face.direction===(cap?3:2);
  for(const vertex of face.vertices){
    const p=[...vertex];
    if(frame){
      if(frame.layers){
        if(p[axis]!==edge)p[axis]=edge+(1-2*edge)*Number(frame.layers)/8;
      }else if(frame.panel){
        if(p[axis]!==edge)p[axis]=.5;
      }else if(frame.id==='framedblocks:framed_slope_slab'){
        p[1]=((p[axis]===edge?p[1]:cap)+Number(frame.top_half==='true'))/2;
      }else if(p[axis]!==edge&&p[1]!==cap){
        p[1]=frame.id.includes('elevated')?.5:cap;
      }
    }
    if(positions.some(v=>v.every((n,i)=>n===p[i])))continue;
    positions.push(p);uv.push(face.uv(moving?vertex:p));
  }
  if(positions.length<3)return;
  return {positions,uv,texture,tint:!!face.tinted,shade:face.shade!==false};
}

export async function buildSurface(states,{scan,runtime},measureOnly=false){
  const defaults=new Map(runtime?.blocks.map(b=>[b.id,b]));
  const ids=new Set(states.map(s=>block(s).id));
  const entries=await resources(ids,scan.sources);
  const cache=new Map(),previews=new Map(),sprites=new Map(),textures=[],models=Object.create(null);
  function sprite(bytes){
    if(!bytes)return -1;
    if(!sprites.has(bytes)){
      if(textures.length>=1024)return -1;
      sprites.set(bytes,textures.length);
      textures.push(measureOnly?null:Buffer.from(bytes).toString('base64'));
    }
    return sprites.get(bytes);
  }
  let remaining=65536;
  for(const state of states){
    if(remaining<=0)break;
    const {id,frame}=block(state);
    const path=pathFor('state',id);
    if(!entries[path])continue;
    try{
      if(!previews.has(id)){
        const def=JSON.parse(Buffer.from(entries[path]).toString('utf8'));
        const preview=readBlockPreview(def,entries,cache,readBlockState(path,def));
        if(preview)preview.defaults=defaults.get(id)?.defaults;
        previews.set(id,preview);
      }
      const preview=previews.get(id),key=frame?id:state;
      const geometry=blockPreviewGeometry(preview,key);
      const faces=[];
      let complete=true;
      for(const box of geometry?.boxes||[])for(const face of box.faces){
        if(!face)continue;
        if(!face.texture)complete=false;
        const data=faceData(face,frame,sprite(face.texture));
        if(data)faces.push(data);
      }
      if(faces.length>remaining)break;
      remaining-=faces.length;
      if(!faces.length||!complete){
        const tex=sprite(blockPreviewParticles(preview,key)[0]);
        if(tex<0)continue;
        if(!faces.length)faces.push(...cube(tex));
        for(const f of faces)if(f.texture<0)f.texture=tex;
        complete=false;
      }
      if(faces.some(f=>f.texture<0))continue;
      models[state]={faces,complete,light:defaults.get(id)?.light||0};
    }catch{/* Missing or custom model. Keep the original fallback for this state. */}
  }
  return {models,textures};
}
function cube(texture){
  const faces=[];
  for(const [i,[u,v]] of [[1,2],[2,1],[2,0],[0,2],[0,1],[1,0]].entries()){
    const positions=[[0,0],[1,0],[1,1],[0,1]].map(([a,b])=>{
      const p=[0,0,0];p[i>>1]=1-i%2;p[u]=a;p[v]=b;return p;
    });
    faces.push({positions,uv:[[0,1],[1,1],[1,0],[0,0]],texture,shade:true});
  }
  return faces;
}

// Report the authored render envelope in sixteenths of a block. These are
// not collision volumes. One representative state cannot describe moving pieces.
let catalog;
export async function addModelFacts(rows,client){
  const {scan}=client;
  if(!scan.sources||!rows.length)return;
  if(catalog?.key!==scan.fingerprint)catalog={key:scan.fingerprint,values:new Map()};
  const cache=catalog.values;
  const missing=rows.filter(b=>!cache.has(b.id)&&!b.id.startsWith('framedblocks:')).map(b=>b.id);
  if(missing.length){
    const {models}=await buildSurface(missing,client,true);
    for(const id of missing){
      const model=models[id];
      if(!model?.complete){cache.set(id,null);continue}
      const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
      for(const face of model.faces)for(const point of face.positions)for(let k=0;k<3;k++){
        const n=Math.round(point[k]*160)/10;
        min[k]=Math.min(min[k],n);max[k]=Math.max(max[k],n);
      }
      cache.set(id,{min,max,faces:model.faces.length,sprites:new Set(model.faces.map(f=>f.texture)).size});
    }
  }
  for(const row of rows){
    const shape=cache.get(row.id);
    if(shape)row.renderBounds=shape;
  }
}
