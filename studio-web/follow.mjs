import {mkdir,readFile,writeFile,rename,stat} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {request} from '../packages/live-agent/live.mjs';

export const defaultDir=resolve(process.env.ARCHIVOX_HOME||'.archivox-live','viewer');
const digest=s=>createHash('sha256').update(s).digest('hex');
export async function atomic(file,text){
  await writeFile(file+'.tmp',text);
  await rename(file+'.tmp',file);
}
function bounds({min,max,dimension}){
  if(![min,max].every(p=>Array.isArray(p)&&p.length===3&&p.every(Number.isSafeInteger))||
    !min.every((x,i)=>x<=max[i])||typeof dimension!=='string')throw Error('bounds');
  const volume=min.reduce((a,x,i)=>a*(max[i]-x+1),1);
  if(volume>2097152||([0,2].reduce((a,i)=>a*((max[i]>>4)-(min[i]>>4)+1),1)>128))throw Error('oversize');
  return {min,max,dimension};
}
export function compose(base,proposal){
  if(proposal.base!==base.revision||!Array.isArray(proposal.blocks)||proposal.blocks.length>2097152)throw Error('stale');
  const key=b=>b.slice(0,3).join();
  const cells=new Map(base.blocks.map(b=>[key(b),b]));
  for(const b of proposal.blocks){
    if(!Array.isArray(b)||b.length!==4||typeof b[3]!=='string'||b[3].length>512||
      !b.slice(0,3).every((x,i)=>Number.isSafeInteger(x)&&x>=base.min[i]&&x<=base.max[i]))throw Error('bounds');
    if(b[3]==='minecraft:air')cells.delete(key(b));else cells.set(key(b),b);
  }
  return {...base,blocks:[...cells.values()],title:String(proposal.title||'设计预览').slice(0,70)};
}
export function follower({call=request,player=process.env.ARCHIVOX_PLAYER,dir=defaultDir,scope=''}={}){
  let state={message:'等待连接'},base,draft,previous,lastScan=0,previewStamp,task,timer,closed=false;
  const focus=player?{player}:{};
  async function inspect(){
    const p=await call('player',focus);
    const box=bounds(await call('selection',{player:p.player}));
    if(p.dimension!==box.dimension)throw Error('changed');
    return {...box,player:p.player};
  }
  async function update(){
    try{
      const selected=await inspect(),key=JSON.stringify(selected);
      if(key!==previous){
        previous=key;lastScan=0;
        state={message:'检测到新选区，等待范围稳定',online:true};return;
      }
      if(Date.now()-lastScan>=3000){
        const {blocks}=await call('scan',bounds(selected));
        if(JSON.stringify(await inspect())!==key)throw Error('changed');
        const revision=digest(scope+key+JSON.stringify(blocks));
        if(base?.revision!==revision){
          const next={...selected,blocks,revision};
          await mkdir(dir,{recursive:true});
          await atomic(join(dir,'selection.json'),JSON.stringify(next));
          base=next;draft=null;previewStamp=null;
        }
        lastScan=Date.now();
      }
      const path=join(dir,'preview.json');
      const info=await stat(path).catch(()=>null);
      const stamp=info?.mtimeMs;
      if(stamp!==previewStamp){
        draft=null;
        if(info){
          const p=JSON.parse(await readFile(path,'utf8'));
          if(p.base===base.revision)draft=compose(base,p);
        }
        previewStamp=stamp;
      }
      state={online:true,message:'选区同步中',player:base.player,dimension:base.dimension,min:base.min,max:base.max,
        checked:lastScan,revision:base.revision,draft:draft?previewStamp:null};
    }catch(e){
      lastScan=0;
      const reason=String(e.message);
      const match=[
        [/online operator/,'等待有权限的玩家选区'],[/Specify an online/,'请在 Codex 指定在线玩家 ID'],[/offline/,'等待指定玩家上线'],
        [/credential/,'请配置当前桥接地址对应的访问凭据'],
        [/cuboid|WorldEdit/,'等待木斧选取两个对角'],[/oversize/,'范围过大，请缩小选区'],
        [/Chunk not loaded|unloaded/,'等待选区区块载入'],[/changed/,'选区已变动，重新读取'],
        [/bounds|stale|JSON/,'正在等待有效预览']
      ].find(([re])=>re.test(reason));
      state={online:!!match,message:match?.[1]||'服务器未连接'};
    }
  }
  const tick=()=>task??=(update().finally(()=>{task=null}));
  const loop=async()=>{await tick();if(!closed)timer=setTimeout(loop,1200).unref()};
  return {tick,start:loop,close(){closed=true;clearTimeout(timer)},status:()=>state,
    get(key){if(!state.revision)return null;return key==='source'?base:state.draft?draft:null}};
}
