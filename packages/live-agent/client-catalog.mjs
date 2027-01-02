// Read-only, offline discovery. Client assets describe appearances and hints;
// only a live registry can establish that a block or property is available.
import {homedir} from 'node:os';
import {basename,dirname,join,resolve} from 'node:path';
import {mkdir,readFile,readdir,rename,stat,writeFile,rm} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {crc32,inflateRawSync} from 'node:zlib';
import {openResourceArchive,maxArchiveBytes} from '../mod-resources/src/archive.ts';
import {readBlockState} from '../mod-resources/src/blockstates.ts';
import {resourceIdentifier} from '../mod-resources/src/resource-values.ts';
import {textureHeader} from '../mod-resources/src/png-header.ts';

const schema=1,MiB=1024*1024;
const digest=value=>createHash('sha256').update(value).digest('hex');
const names=dir=>readdir(dir,{withFileTypes:true}).catch(()=>[]);
const isDir=p=>stat(p).then(s=>s.isDirectory(),()=>false);
const jars=async dir=>(await names(dir)).filter(e=>e.isFile()&&/\.jar$/i.test(e.name)).map(e=>join(dir,e.name)).sort();
async function json(file,max=8*MiB){
  try{if((await stat(file)).size<=max)return JSON.parse(await readFile(file,'utf8'))}catch{}
}
async function atomic(file,content){
  const tmp=file+'.'+randomUUID();
  try{await writeFile(tmp,content,{mode:0o600});await rename(tmp,file)}
  finally{await rm(tmp,{force:true})}
}

export async function discoverClient(preferred=''){
  const home=homedir(),app=process.env.APPDATA||join(home,'AppData','Roaming');
  const hint=preferred||process.env.ARCHIVOX_CLIENT;
  const roots=hint?[resolve(hint.replace(/^~(?=[\\/]|$)/,home))]:[
    resolve(import.meta.dirname,'../../../Deuterium IX/.minecraft'),join(app,'.minecraft'),join(home,'.minecraft'),
    join(home,'Library/Application Support/minecraft'),join(home,'Desktop/Deuterium IX/.minecraft')];
  if(!hint){
    for(const parent of [join(app,'PrismLauncher/instances'),join(home,'.local/share/PrismLauncher/instances'),
      join(home,'Library/Application Support/PrismLauncher/instances'),join(home,'curseforge/minecraft/Instances'),
      join(app,'ModrinthApp/profiles'),join(app,'MultiMC/instances')]){
      for(const entry of await names(parent))if(entry.isDirectory())roots.push(join(parent,entry.name));
    }
  }
  for(let root of roots){
    if(basename(root).toLowerCase()==='mods')root=dirname(root);
    for(const dir of [join(root,'.minecraft'),join(root,'minecraft'),root]){
      if(await isDir(join(dir,'versions'))||await isDir(join(dir,'mods'))||
        (basename(dirname(dir))==='versions'&&(await jars(dir)).length))return resolve(dir);
    }
  }
  throw Error('未找到 Minecraft 客户端，请指定 .minecraft 或包含 mods 的实例目录');
}

async function inputs(dir){
  const isolated=basename(dirname(dir))==='versions';
  const root=isolated?dirname(dirname(dir)):dir;
  const versions=join(root,'versions');
  const candidates=[];
  for(const e of await names(versions)){
    if(!e.isDirectory())continue;
    const path=join(versions,e.name);
    const meta=join(path,e.name+'.json');
    const time=await stat(meta).then(s=>s.mtimeMs,()=>0);
    if(time||(await jars(path)).length)candidates.push({path,time});
  }
  candidates.sort((a,b)=>b.time-a.time||b.path.localeCompare(a.path));
  const selected=isolated?dir:candidates[0]?.path;
  let path=selected,vanilla,assets;
  for(let depth=0;path&&depth<8;depth++){
    const meta=await json(join(path,basename(path)+'.json'));
    assets??=meta?.assetIndex?.id||meta?.assets;
    const parent=meta?.jar||meta?.inheritsFrom;
    const file=join(path,basename(path)+'.jar');
    if(await stat(file).then(s=>s.isFile(),()=>false))vanilla=file;
    if(!parent||!/^[\w. +()-]+$/.test(parent)||parent==='.'||parent==='..'||parent===basename(path))break;
    path=join(versions,parent);
  }
  if(!vanilla&&selected)vanilla=(await jars(selected))[0];
  const local=selected?await jars(join(selected,'mods')):[];
  const mods=local.length?local:await jars(join(dir,'mods'));
  const files=vanilla?[vanilla,...mods]:mods;
  if(!files.length)throw Error('客户端目录没有可读取的游戏或模组 JAR');
  const locales=[];
  if(typeof assets==='string'&&/^[\w.-]+$/.test(assets)){
    const index=await json(join(root,'assets/indexes',assets+'.json'),32*MiB);
    for(const lang of ['zh_cn','en_us']){
      const key=index?.objects?.['minecraft/lang/'+lang+'.json']?.hash;
      if(!/^[0-9a-f]{40}$/.test(key))continue;
      const file=join(root,'assets/objects',key.slice(0,2),key);
      const info=await stat(file).catch(()=>null);
      if(info)locales.push({lang,file,size:info.size,mtime:info.mtimeMs});
    }
  }
  return {files,locales,vanilla,gameDir:local.length?selected:dir};
}

export async function gameDirectory(clientPath){
  return (await inputs(clientPath)).gameDir;
}

// A few local asset packs exceed the upload reader's 128 MiB cap. Use only
// bounded metadata/resources from single-disk, non-Zip64 JARs for those files.
export function archive(bytes){
  if(bytes.length<=maxArchiveBytes)return openResourceArchive(bytes);
  const u16=p=>bytes.readUInt16LE(p),u32=p=>bytes.readUInt32LE(p);
  let end=bytes.length-22;
  while(end>=bytes.length-65557&&(u32(end)!==0x06054b50||end+22+u16(end+20)!==bytes.length))end--;
  if(end<bytes.length-65557||u16(end+4)||u16(end+6)||u16(end+10)===65535)throw Error('不支持的大型 JAR 目录');
  const directory=u32(end+16);
  function* entries(){
    let p=directory;
    for(let i=0;i<u16(end+10);i++){
      if(p+46>end||u32(p)!==0x02014b50)throw Error('JAR 索引异常');
      const n=u16(p+28);
      if(n<=512&&!(u16(p+8)&1))yield {path:bytes.toString('utf8',p+46,p+46+n),size:u32(p+24),packed:u32(p+20),
        offset:u32(p+42),method:u16(p+10),checksum:u32(p+16)};
      p+=46+n+u16(p+30)+u16(p+32);
    }
  }
  function extract({path,size,packed,offset:p,method,checksum}){
    if(p+30>directory||u32(p)!==0x04034b50||u16(p+8)!==method||!size||size>16*MiB)return;
    const name=p+30+u16(p+26),start=name+u16(p+28);
    if(start+packed>directory||bytes.toString('utf8',p+30,name)!==path)return;
    const data=bytes.subarray(start,start+packed);
    const result=method===0?data:method===8?inflateRawSync(data,{maxOutputLength:size}):null;
    if(result?.length===size&&crc32(result)===checksum)return result;
  }
  return {entries,extract};
}

const clean=(v,n=256)=>typeof v==='string'?v.replace(/§[0-9a-fk-or]/ig,'').replace(/\s+/g,' ').trim().slice(0,n):'';
function metadata(meta,vanilla){
  const out=[];
  const add=(id,name,description,version)=>{
    if(/^[a-z0-9_.-]{1,128}$/.test(id||''))out.push({id,name:clean(name)||id,description:clean(description,1200),version:clean(version)});
  };
  if(vanilla)add('minecraft','Minecraft','',meta.version?.id);
  const manifest=meta.manifest?.match(/^Implementation-Version:\s*([^\r\n]+)/mi)?.[1];
  if(meta.toml)for(const section of meta.toml.split(/^\s*\[\[mods\]\]\s*(?:#[^\n]*)?$/gm).slice(1)){
    const values={};
    for(const [,key,multi,triple,single] of section.split(/^\s*\[/m,1)[0].matchAll(/^\s*(modId|version|displayName|description)\s*=\s*(?:'''([\s\S]*?)'''|"""([\s\S]*?)"""|["']([^\r\n]*)["'])/gm)){
      values[key]=multi??triple??single;
    }
    add(values.modId,values.displayName,values.description,values.version?.includes('$')?manifest:values.version);
  }
  if(!out.length&&meta.fabric){
    const m=meta.fabric;
    add(m.id,m.name,m.description,m.version);
  }
  return out;
}

function language(layer,lang,values){
  for(const [key,v] of Object.entries(values||{})){
    if(key.startsWith('block.')&&typeof v==='string')layer[lang][key]=clean(v);
  }
}

function parseJar(bytes,vanilla){
  const zip=archive(bytes);
  const layer={blocks:[],models:[],textures:[],zh_cn:{},en_us:{}};
  const meta={};
  let budget=192*MiB;
  for(const e of zip.entries()){
    const p=e.path;
    if(p.length>512||!e.size||e.size>16*MiB||e.packed>16*MiB)continue;
    const m=/^assets\/([a-z0-9_.-]+)\/(blockstates|models|textures|lang)\/([a-z0-9_./-]+)\.(json|png)$/.exec(p);
    if(!m&&!/^(version\.json|fabric\.mod\.json|META-INF\/((neoforge\.)?mods\.toml|MANIFEST\.MF))$/.test(p))continue;
    if(m?.[2]==='textures'){
      if(m[4]==='png'&&e.size<=512*1024)layer.textures.push(m[1]+':'+m[3]);
      continue;
    }
    if(m&&(m[4]!=='json'||m[2]==='models'&&m[3].startsWith('item/')||
      m[2]==='lang'&&!['zh_cn','en_us'].includes(m[3])))continue;
    if(e.size>budget||e.size>2*MiB&&m?.[2]!=='lang')continue;
    budget-=e.size;
    try{
      const data=zip.extract(e);
      if(!data)continue;
      const text=Buffer.from(data.buffer,data.byteOffset,data.byteLength).toString('utf8').replace(/^\uFEFF/,'');
      if(!m){
        if(p==='version.json')meta.version=JSON.parse(text);
        if(p==='fabric.mod.json')meta.fabric=JSON.parse(text);
        if(p.endsWith('mods.toml')&&(!meta.toml||p.includes('neoforge')))meta.toml=text;
        if(p.endsWith('MANIFEST.MF'))meta.manifest=text;
        continue;
      }
      const value=JSON.parse(text),id=resourceIdentifier(m[1]+':'+m[3]);
      if(!id||!value)continue;
      if(m[2]==='lang')language(layer,m[3],value);
      if(m[2]==='models'){
        const refs=Object.entries(value.textures||{}).filter(([,v])=>typeof v==='string'&&v.length<=512).slice(0,128);
        layer.models.push([id,resourceIdentifier(value.parent),refs]);
      }
      if(m[2]==='blockstates'){
        const parsed=readBlockState(p,value);
        const properties=Object.fromEntries(parsed.properties.map(({name,values})=>[name,values]));
        const choices=Object.values(value.variants||{}).concat(Array.isArray(value.multipart)?value.multipart.map(x=>x?.apply):[]);
        const models=[...new Set(choices.flat().map(x=>resourceIdentifier(x?.model)).filter(Boolean))].slice(0,12);
        layer.blocks.push({id,properties,models});
      }
    }catch{/* Omit a malformed resource without discarding the rest of a mod. */}
  }
  layer.mods=metadata(meta,vanilla);
  return layer;
}

function resolveTexture(id,choices,models,textures){
  const [ns,name]=id.split(':');
  for(const model of choices){
    let key=model;
    const variables=new Map();
    for(let depth=0;depth<16&&models.has(key);depth++){
      const [parent,refs]=models.get(key);
      for(const [k,v] of refs)if(!variables.has(k))variables.set(k,v);
      key=parent;
    }
    for(const k of ['all','side','front','texture','particle','top',...variables.keys()]){
      let ref=variables.get(k);
      for(let i=0;i<16&&ref?.startsWith('#');i++)ref=variables.get(ref.slice(1));
      const target=resourceIdentifier(ref);
      if(textures.has(target))return target;
    }
  }
  return [ns+':block/'+name,ns+':block_/'+name,ns+':blocks/'+name].find(x=>textures.has(x));
}

const clues=[
  ['roof',/roof|shingle|gable|eaves/],['furniture',/chair|furniture|table|couch|bench|cabinet|shelf|sofa/],
  ['wall',/wall|brick|pillar/],['floor',/floor|tile|parquet/],['road',/road|path|paving|pavement/],
  ['opening',/door|window|gate|shutter/],['glass',/glass|pane(?:_|$)/],['light',/lamp|lantern|light|torch/],
  ['wood',/plank|wood|_log|oak|spruce|birch/],['stone',/stone|marble|slate|granite|quartz/],
  ['plant',/plant|flower|leaves|grass|sapling/],['stairs',/stairs|slab|step/],['rail',/fence|rail|baluster/]
];

export async function scanClient(clientPath,cacheDir=join(process.env.CODEX_HOME||join(homedir(),'.codex'),'archivox-materials/cache')){
  const root=await discoverClient(clientPath);
  const {files,locales,vanilla}=await inputs(root);
  const cache=resolve(cacheDir),png=join(cache,'textures');
  await mkdir(png,{recursive:true,mode:0o700});
  const stats={scanned:0,reused:0,total:files.length},keys=[],issues=[];
  const mods=new Map(),states=new Map(),models=new Map(),textures=new Map(),sources=new Map();
  const labels={zh_cn:{},en_us:{}};
  for(const file of files){
    const info=await stat(file);
    const key=digest(JSON.stringify([schema,file,info.size,info.mtimeMs,file===vanilla]));
    keys.push(key);
    const cached=join(cache,key+'.json');
    let layer=await json(cached,128*MiB);
    if(!['blocks','mods','models','textures'].every(k=>Array.isArray(layer?.[k]))){
      stats.scanned++;
      try{
        if(info.size>512*MiB)throw Error('单个客户端 JAR 超出 512 MiB');
        layer=parseJar(await readFile(file),file===vanilla);
      }catch(e){issues.push({jar:basename(file),message:e.message});continue}
      await atomic(cached,JSON.stringify(layer));
    }else stats.reused++;
    for(const mod of layer.mods)mods.set(mod.id,mod);
    // Keep source paths private. The viewer only receives resolved faces and pixels.
    const jar={file,size:info.size,mtime:info.mtimeMs};
    for(const block of layer.blocks){
      states.set(block.id,block);
      sources.set('state/'+block.id,jar);
    }
    for(const [id,parent,refs] of layer.models){
      models.set(id,[parent,refs]);
      sources.set('model/'+id,jar);
    }
    for(const id of layer.textures){
      textures.set(id,{file,key});
      sources.set('texture/'+id,jar);
    }
    for(const lang of ['zh_cn','en_us'])Object.assign(labels[lang],layer[lang]);
  }
  for(const {lang,file} of locales)language(labels,lang,await json(file));
  const fingerprint=digest(JSON.stringify([keys,locales]));
  const existing=new Set((await names(png)).filter(e=>e.isFile()).map(e=>e.name));
  const needed=new Map(),blocks=[];
  for(const {id,properties,models:choices} of states.values()){
    const key='block.'+id.replace(':','.').replaceAll('/','.');
    const nameZh=labels.zh_cn[key],nameEn=labels.en_us[key];
    const description=labels.zh_cn[key+'.desc']||labels.en_us[key+'.desc'];
    const tags=clues.filter(([,pattern])=>pattern.test(id)).map(([name])=>name);
    const block={id,name:nameZh||nameEn||id,nameZh,nameEn,description,properties,model:choices[0],tags};
    blocks.push(block);
    const texture=resolveTexture(id,choices,models,textures);
    if(!texture)continue;
    const src=textures.get(texture);
    const filename=digest(src.key+':'+texture)+'.png';
    const path=join(png,filename);
    if(existing.has(filename)){block.texture=path;continue}
    if(!needed.has(src.file))needed.set(src.file,new Map());
    const images=needed.get(src.file);
    if(!images.has(texture))images.set(texture,{path,targets:[]});
    images.get(texture).targets.push(block);
  }
  for(const [file,images] of needed){
    let zip;
    try{zip=archive(await readFile(file))}
    catch(e){issues.push({jar:basename(file),message:e.message});continue}
    let batch=[];
    for(const e of zip.entries()){
      const m=/^assets\/([^/]+)\/textures\/(.+)\.png$/.exec(e.path);
      const image=m&&images.get(m[1]+':'+m[2]);
      if(!image||e.size>512*1024)continue;
      let data;
      try{data=zip.extract(e)}catch{continue}
      if(!data||!textureHeader(data))continue;
      images.delete(m[1]+':'+m[2]);
      batch.push(atomic(image.path,data).then(()=>{for(const b of image.targets)b.texture=image.path}));
      if(batch.length>=32){await Promise.all(batch);batch=[]}
    }
    await Promise.all(batch);
  }
  return {mods:[...mods.values()],blocks,stats,fingerprint,issues,sources};
}
