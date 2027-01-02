import {readFile,stat,writeFile,rename} from 'node:fs/promises';
import {join} from 'node:path';
import {codexDesign} from '../packages/live-agent/architect.mjs';
const dir=join(import.meta.dirname,'../../alpine');
const read=name=>readFile(join(dir,name));
const json=async name=>JSON.parse(await read(name));
const files={land:'natural.json',estate:'scene-built.json',draft:'massing.json',roads:'roads-scene.json'};
export async function catalog(){
  const data={};
  for(const [key,file] of Object.entries(files)){
    const info=await stat(join(dir,file)).catch(()=>null);
    if(info)data[key]={stamp:info.mtimeMs,images:[]};
  }
  return data;
}
export async function snapshot(key){
  if(key==='land')return extract();
  const data=await json(files[key]);
  if(key==='estate'||key==='roads'){
    const {after,beforeWithoutJump,routes}=await json('roads.json').catch(()=>({}));
    return {...data,alpine:true,dimension:'minecraft:overworld',routes:key==='roads'?routes:null,
      walk:key==='roads'?after:beforeWithoutJump};
  }
  const {blocks:natural,...base}=await extract();
  const cells=new Map(natural.map(b=>[b.slice(0,3).join(),b]));
  for(const b of data.blocks)cells.set(b.slice(0,3).join(),b);
  return {...base,...data,blocks:[...cells.values()]};
}
// Keep the designer's waypoints. Search nearby traversable cells between pairs.
function contour(points,occupied,start,end){
  const [x,z]=start,[u,v]=end;
  const q=[start],prev=new Map([[start.join(),null]]);
  for(let i=0;i<q.length&&i<2048;i++){
    const p=q[i],key=p.join();
    if(key===end.join()){
      const path=[];
      for(let t=p;t;t=prev.get(t.join()))path.push(t);
      return path.reverse();
    }
    const next=[[1,0],[-1,0],[0,1],[0,-1]].map(([a,b])=>[a+p[0],b+p[1]]);
    const dist=([a,b])=>Math.abs(a-u)+Math.abs(b-v);
    for(const r of next.sort((a,b)=>dist(a)-dist(b))){
      const k=r.join(),b=points.get(k);
      if(!b||prev.has(k)||b[3].endsWith(':water')||occupied.has(k)&&k!==end.join())continue;
      if(Math.abs(b[1]-points.get(key)[1])>1||dist(r)>dist([x,z])+12)continue;
      prev.set(k,p);q.push(r);
    }
  }
  return null;
}
export function massing(site,plan){
  const points=new Map(site.columns.map(b=>[[b[0],b[2]].join(),b]));
  const blocks=[],report=[];
  if(!Array.isArray(plan.volumes)||!plan.volumes.length||plan.volumes.length>32)throw Error('体量数超限');
  const occupied=new Set();
  for(const v of plan.volumes){
    const [name,x,z,w,d,h]=v;
    if(typeof name!=='string'||name.length>32||![x,z,w,d,h].every(Number.isSafeInteger)||Math.min(w,d,h)<2||Math.max(w,d)>48||h>80)throw Error('体量参数错误');
    const footprint=[];
    for(let i=x;i<x+w;i++)for(let j=z;j<z+d;j++){
      const p=points.get([i,j].join());
      if(!p)throw Error('体量超出场地');
      footprint.push(p);
    }
    const levels=footprint.map(p=>p[1]),base=Math.max(...levels)+1;
    if(base+h>site.max[1])throw Error('高度超限');
    let overlap=0;
    for(const [i,y,j] of footprint){
      const k=[i,j].join();
      if(occupied.has(k))overlap++;
      occupied.add(k);
      const edge=i===x||i===x+w-1||j===z||j===z+d-1;
      if(edge)for(let l=y+1;l<base+h;l++)blocks.push([i,l,j,l<base?'minecraft:gray_concrete':'minecraft:white_concrete']);
      blocks.push([i,base+h-1,j,'minecraft:orange_terracotta']);
    }
    report.push(name+' · '+[x,base,z].join(' ')+' / '+[w,d,h].join('×')+' / 高差 '+(base-1-Math.min(...levels))+' / 占水 '+footprint.filter(p=>p[3].endsWith(':water')).length+' / 重叠 '+overlap);
  }
  if(!Array.isArray(plan.routes)||!plan.routes.length||plan.routes.length>30)throw Error('缺少道路设计');
  let steep=0;
  const issues=[];
  for(const path of plan.routes){
    if(!Array.isArray(path)||path.length<2||path.length>48)throw Error('道路节点错误');
    let prev;
    for(let n=1;n<path.length;n++){
      const [x,z]=path[n-1],[u,v]=path[n];
      if(![x,z,u,v].every(Number.isSafeInteger)||!points.has([x,z].join())||!points.has([u,v].join()))throw Error('道路超出场地');
      const steps=Math.max(1,Math.abs(x-u),Math.abs(z-v));
      let pathCells=contour(points,occupied,[x,z],[u,v]);
      if(!pathCells&&n+1<path.length&&plan.routes.filter(r=>r.some(p=>p.join()===[u,v].join())).length===1){
        const next=path[n+1];
        if(Array.isArray(next)&&next.length===2&&next.every(Number.isSafeInteger)&&points.has(next.join())){
          pathCells=contour(points,occupied,[x,z],next);
          if(pathCells)n++;
        }
      }
      const route=pathCells??Array.from({length:steps+1},(_,t)=>[Math.round(x+(u-x)*t/steps),Math.round(z+(v-z)*t/steps)]);
      for(const [i,j] of route){
        const y=points.get([i,j].join())[1]+1;
        const bad=prev!==undefined&&Math.abs(y-prev)>1;
        if(bad){steep++;if(issues.length<50)issues.push([i,j,prev,y])}
        prev=y;
        blocks.push([i,y,j,bad?'minecraft:red_concrete':'minecraft:lime_concrete']);
      }
    }
  }
  return {blocks,report,steep,issues,plan};
}
async function survey(){
  const {terrain}=await import('../packages/live-agent/anvil-map.mjs');
  const cells=[];
  const surface=await terrain(join(dir,'../dx-alpine/lake-pristine/region'),-224,-192,256,b=>cells.push(b));
  const heights=new Map(surface.columns.map(([x,y,z])=>[x*1000+z,y]));
  const bounds=new Map();
  for(const [k,y] of heights)bounds.set(k,Math.min(y,...[1,-1,1000,-1000].map(d=>heights.get(k+d)??y))-1);
  const blocks=cells.filter(([x,y,z,state])=>{
    const k=x*1000+z;
    return y>=bounds.get(k)&&(y<=heights.get(k)||/leaves|log|wood|snow$/.test(state));
  });
  return {surface,blocks};
}
export async function extract(){
  const {surface,blocks}=await survey();
  return {min:surface.min,max:surface.max,dimension:'minecraft:overworld',blocks,alpine:true};
}
export async function propose(wish){
  const {surface}=await survey();
  const {draw}=await import('../packages/live-agent/anvil-map.mjs');
  await draw(surface,join(dir,'terrain-web.png'));
  const site={...surface,columns:surface.columns.filter(([x,,z])=>x>=-192&&z<=31)};
  const grid=site.columns.filter(([x,,z])=>x%8===0&&z%8===0).map(([x,y,z,s])=>[x,z,s.endsWith(':water')?'湖':y]);
  const prompt='你是中世纪山城建筑师。根据真实场地和愿望制作体量草模与道路中心线，先路网后建筑。图为北向上，范围 X -224..31 Z -192..63，蓝色是湖。可设计范围 X Z 均为 -192..31，东为+X 南为+Z。采样[x,z,地面Y或湖]为'+JSON.stringify(grid)+'。选缓坡，避水避重叠，分散体量留出广场，曲折连续道路连到各入口，顺等高线缓升。只返回JSON {"summary":"中文简述","volumes":[["建筑名",最小x,最小z,宽,深,高]],"routes":[[[x,z],[x,z]]]}。所有数取整数，5至16栋，宽深4至32高4至60，每条路2至40点。愿望 '+wish;
  const previous=await json(files.draft).catch(()=>null);
  const feedback=previous?' 这是上一版及实测场地问题。可按愿望调整，消除陡坎、重叠和水面冲突。'+JSON.stringify({plan:previous.plan,report:previous.report,steep:previous.steep,issues:previous.issues}):'';
  const result=massing(site,JSON.parse(await codexDesign(prompt+feedback,[await read('terrain-web.png')])));
  const dest=join(dir,files.draft);
  await writeFile(dest+'.tmp',JSON.stringify(result));
  await rename(dest+'.tmp',dest);
  return {count:result.blocks.length,report:result.report,steep:result.steep};
}
